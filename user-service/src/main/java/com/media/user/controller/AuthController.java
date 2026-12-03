package com.media.user.controller;

import com.media.user.dto.AuthResponse;
import com.media.user.dto.LoginRequest;
import com.media.user.dto.RegisterRequest;
import com.media.user.dto.RegisterWithOtpRequest;
import com.media.user.dto.SendOtpRequest;
import com.media.user.model.Role;
import com.media.user.model.User;
import com.media.user.model.UserSessionLog;
import com.media.user.repository.UserRepository;
import com.media.user.repository.UserSessionLogRepository;
import com.media.user.security.JwtUtils;
import com.media.user.service.EmailService;
import com.media.user.service.OtpService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.web.client.RestClient;
import java.time.Duration;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.Map;
import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api")
public class AuthController {

    private final UserRepository userRepository;
    private final UserSessionLogRepository userSessionLogRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtUtils jwtUtils;
    private final OtpService otpService;
    private final EmailService emailService;
    private final RestClient restClient = RestClient.create();

    public AuthController(
            UserRepository userRepository, 
            UserSessionLogRepository userSessionLogRepository,
            PasswordEncoder passwordEncoder, 
            JwtUtils jwtUtils, 
            OtpService otpService,
            EmailService emailService) {
        this.userRepository = userRepository;
        this.userSessionLogRepository = userSessionLogRepository;
        this.passwordEncoder = passwordEncoder;
        this.jwtUtils = jwtUtils;
        this.otpService = otpService;
        this.emailService = emailService;
    }

    private static final String AUTH_COOKIE_NAME = "LC_AUTH_TOKEN";

    private ResponseCookie buildAuthCookie(String token, HttpServletRequest request) {
        boolean isLocalHttp = request != null
                && !"https".equalsIgnoreCase(request.getHeader("X-Forwarded-Proto"))
                && !request.isSecure()
                && ("localhost".equalsIgnoreCase(request.getServerName()) || "127.0.0.1".equals(request.getServerName()));
        return ResponseCookie.from(AUTH_COOKIE_NAME, token)
                .httpOnly(true)
                .secure(!isLocalHttp)
                .path("/")
                .sameSite("Lax")
                .maxAge(Duration.ofHours(24))
                .build();
    }

    private ResponseCookie buildLogoutCookie(HttpServletRequest request) {
        boolean isLocalHttp = request != null
                && !"https".equalsIgnoreCase(request.getHeader("X-Forwarded-Proto"))
                && !request.isSecure()
                && ("localhost".equalsIgnoreCase(request.getServerName()) || "127.0.0.1".equals(request.getServerName()));
        return ResponseCookie.from(AUTH_COOKIE_NAME, "")
                .httpOnly(true)
                .secure(!isLocalHttp)
                .path("/")
                .sameSite("Lax")
                .maxAge(0)
                .build();
    }

    private String sanitizePlainText(String input) {
        if (input == null) return null;
        return input.replaceAll("<[^>]*>", "").replaceAll("(?i)javascript:|vbscript:", "").trim();
    }

    private boolean isSafeMediaUrl(String url) {
        if (url == null || url.isBlank()) return true;
        String trimmed = url.trim().toLowerCase();
        return trimmed.startsWith("https://") || trimmed.startsWith("http://") || trimmed.startsWith("/api/medias/");
    }

    private String extractIp(HttpServletRequest request) {
        if (request == null) return "127.0.0.1";
        String ip = request.getHeader("X-Forwarded-For");
        if (ip == null || ip.isEmpty() || "unknown".equalsIgnoreCase(ip)) {
            ip = request.getHeader("X-Real-IP");
        }
        if (ip == null || ip.isEmpty() || "unknown".equalsIgnoreCase(ip)) {
            ip = request.getRemoteAddr();
        }
        if (ip != null && ip.contains(",")) {
            ip = ip.split(",")[0].trim();
        }
        return ip != null ? ip : "127.0.0.1";
    }

    private String extractDeviceType(String userAgent) {
        if (userAgent == null) return "Mobile / Smartphone";
        String ua = userAgent.toLowerCase();
        if (ua.contains("android")) return "Mobile (Android)";
        if (ua.contains("iphone") || ua.contains("ipad") || ua.contains("ios")) return "Mobile (iOS / iPhone)";
        if (ua.contains("mobile")) return "Mobile / Smartphone";
        if (ua.contains("windows")) return "Ordinateur (Windows)";
        if (ua.contains("macintosh") || ua.contains("mac os")) return "Ordinateur (Mac)";
        if (ua.contains("linux")) return "Ordinateur (Linux)";
        return "Appareil Connecté";
    }

    // Étape 1 : Demande d'envoi du code OTP par e-mail
    @PostMapping("/auth/send-otp")
    public ResponseEntity<?> sendOtp(@Valid @RequestBody SendOtpRequest request) {
        String email = request.email().trim().toLowerCase();
        if (userRepository.findByEmailIgnoreCase(email).isPresent()) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                    .body(Map.of("message", "Un compte actif est déjà associé à cette adresse e-mail."));
        }
        boolean sent = otpService.generateAndSendOtp(email);
        if (!sent) {
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                    .body(Map.of("message", "Le service d'envoi d'e-mails SMTP (MAIL_PASSWORD) n'est pas encore configuré sur le serveur. Utilisez l'onglet 'Inscription Agent' sur /login pour soumettre votre demande directement à l'administrateur."));
        }
        return ResponseEntity.ok(Map.of(
                "message", "Code de confirmation envoyé avec succès à votre adresse e-mail."
        ));
    }

    // Étape 2 : Inscription autonome sécurisée avec validation du code OTP
    @PostMapping("/auth/register-with-otp")
    public ResponseEntity<?> registerWithOtp(@Valid @RequestBody RegisterWithOtpRequest req, HttpServletRequest request) {
        String email = req.email().trim().toLowerCase();
        String username = req.username().trim();

        if (userRepository.existsByUsername(username)) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                    .body(Map.of("message", "Ce nom d'utilisateur est déjà utilisé."));
        }
        if (userRepository.existsByEmail(email)) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                    .body(Map.of("message", "Cette adresse e-mail est déjà associée à un compte."));
        }

        boolean otpValid = otpService.validateAndConsumeOtp(email, req.otpCode());
        if (!otpValid) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                    .body(Map.of("message", "Code OTP invalide ou expiré (durée de validité : 10 minutes)."));
        }

        // Détermination du rôle demandé
        Role requestedRole = Role.USER;
        if (req.role() != null && !req.role().isBlank()) {
            try {
                Role parsed = Role.valueOf(req.role().toUpperCase());
                if (parsed == Role.JOURNALIST) {
                    requestedRole = Role.JOURNALIST;
                } else if (parsed == Role.SUPERVISOR) {
                    requestedRole = Role.SUPERVISOR;
                } else if (parsed == Role.EDITOR) {
                    requestedRole = Role.EDITOR;
                } else {
                    requestedRole = Role.USER;
                }
            } catch (IllegalArgumentException e) {
                requestedRole = Role.USER;
            }
        }

        // Les comptes de rédaction/direction (Journaliste, Éditeur, Superviseur) sont créés inactifs (en attente d'approbation)
        boolean isActive = (requestedRole == Role.USER || requestedRole == Role.VISITOR);

        User user = User.builder()
                .username(username)
                .email(email)
                .fullName(req.fullName() != null && !req.fullName().isBlank() ? req.fullName().trim() : username)
                .password(passwordEncoder.encode(req.password()))
                .role(requestedRole)
                .emailVerified(true)
                .active(isActive)
                .build();

        userRepository.save(user);

        if (isActive) {
            String token = jwtUtils.generateToken(user.getUsername(), user.getRole().name());
            return ResponseEntity.status(HttpStatus.CREATED)
                    .header(HttpHeaders.SET_COOKIE, buildAuthCookie(token, request).toString())
                    .body(Map.of(
                            "message", "Inscription validée avec succès ! Bienvenue sur LIFE CHANNEL.",
                            "active", true,
                            "token", token,
                            "username", user.getUsername(),
                            "role", user.getRole().name()
                    ));
        } else {
            return ResponseEntity.status(HttpStatus.CREATED).body(Map.of(
                    "message", "Adresse e-mail vérifiée avec succès ! Votre demande d'accès Journaliste a été transmise à la rédaction en chef pour activation.",
                    "active", false,
                    "role", user.getRole().name()
            ));
        }
    }

    @PostMapping("/auth/register")
    public ResponseEntity<?> register(@Valid @RequestBody RegisterRequest registerRequest, HttpServletRequest request) {
        String cleanUsername = registerRequest.username().trim().toLowerCase();
        String cleanEmail = registerRequest.email().trim().toLowerCase();
        String cleanFullName = (registerRequest.fullName() != null && !registerRequest.fullName().isBlank())
                ? sanitizePlainText(registerRequest.fullName())
                : cleanUsername;

        if (userRepository.findByUsernameIgnoreCase(cleanUsername).isPresent()) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                    .body(Map.of("message", "Cet identifiant est déjà utilisé. Veuillez en choisir un autre."));
        }
        if (userRepository.findByEmailIgnoreCase(cleanEmail).isPresent()) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                    .body(Map.of("message", "Cette adresse e-mail est déjà associée à un compte."));
        }

        // Vérifier si la création est effectuée par un Administrateur déjà connecté
        org.springframework.security.core.Authentication auth = 
                org.springframework.security.core.context.SecurityContextHolder.getContext().getAuthentication();
        String creatorRole = "";
        if (auth != null && auth.isAuthenticated() && !"anonymousUser".equals(auth.getPrincipal())) {
            creatorRole = auth.getAuthorities().stream()
                    .map(a -> a.getAuthority().replace("ROLE_", ""))
                    .findFirst().orElse("");
        }
        boolean isAdminCreator = "ADMIN".equals(creatorRole) || "SUPER_ADMIN".equals(creatorRole);

        // Détermination sécurisée du rôle et du statut d'activation
        Role role = Role.USER;
        boolean active = true;

        if (registerRequest.role() != null && !registerRequest.role().isBlank()) {
            try {
                Role requestedRole = Role.valueOf(registerRequest.role().trim().toUpperCase());

                if (isAdminCreator) {
                    // Les administrateurs connectés peuvent attribuer n'importe quel rôle et activer immédiatement
                    role = requestedRole;
                    active = true;
                } else if (requestedRole == Role.JOURNALIST || requestedRole == Role.EDITOR || requestedRole == Role.SUPERVISOR) {
                    // Inscription autonome d'un agent/journaliste : compte obligatoirement inactif jusqu'à validation admin
                    role = requestedRole;
                    active = false;
                } else if (requestedRole == Role.VISITOR) {
                    role = Role.VISITOR;
                    active = true;
                } else {
                    role = Role.USER;
                    active = true;
                }
            } catch (IllegalArgumentException e) {
                role = Role.USER;
            }
        }

        User user = User.builder()
                .username(cleanUsername)
                .fullName(cleanFullName)
                .email(cleanEmail)
                .password(passwordEncoder.encode(registerRequest.password()))
                .role(role)
                .emailVerified(true)
                .active(active)
                .build();

        userRepository.save(user);

        // Envoi d'e-mail de confirmation si SMTP est configuré (non bloquant)
        emailService.sendAccountConfirmationEmail(user.getEmail(), user.getFullName(), user.getRole().name(), active);

        if (active) {
            if (isAdminCreator) {
                // Ne JAMAIS écraser le cookie de session de l'administrateur lorsqu'il crée un autre compte
                return ResponseEntity.status(HttpStatus.CREATED)
                        .body(Map.of(
                                "message", "Compte agent (" + user.getRole().name() + ") créé et activé avec succès !",
                                "active", true,
                                "username", user.getUsername(),
                                "fullName", user.getFullName(),
                                "email", user.getEmail(),
                                "role", user.getRole().name()
                        ));
            }
            String token = jwtUtils.generateToken(user.getUsername(), user.getRole().name());
            return ResponseEntity.status(HttpStatus.CREATED)
                    .header(HttpHeaders.SET_COOKIE, buildAuthCookie(token, request).toString())
                    .body(Map.of(
                            "message", "Compte créé et activé avec succès !",
                            "active", true,
                            "token", token,
                            "username", user.getUsername(),
                            "fullName", user.getFullName(),
                            "email", user.getEmail(),
                            "role", user.getRole().name()
                    ));
        } else {
            return ResponseEntity.status(HttpStatus.CREATED)
                    .body(Map.of(
                            "message", "Votre compte agent (" + user.getRole().name() + ") a été enregistré avec succès. Conformément aux règles de sécurité, il doit être approuvé et activé par un administrateur avant toute première connexion.",
                            "active", false,
                            "username", user.getUsername(),
                            "fullName", user.getFullName(),
                            "email", user.getEmail(),
                            "role", user.getRole().name()
                    ));
        }
    }

    @PostMapping("/auth/login")
    public ResponseEntity<?> login(@Valid @RequestBody LoginRequest loginRequest, HttpServletRequest request) {
        String identifier = loginRequest.username() != null ? loginRequest.username().trim() : "";
        User user = userRepository.findByUsernameIgnoreCase(identifier)
                .or(() -> userRepository.findByEmailIgnoreCase(identifier))
                .orElse(null);

        if (user == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(Map.of("message", "Identifiant ou mot de passe incorrect."));
        }

        // Authentification stricte exclusivement via empreinte BCrypt stockée en base de données
        boolean passwordMatches = passwordEncoder.matches(loginRequest.password(), user.getPassword());

        if (!passwordMatches) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(Map.of("message", "Identifiant ou mot de passe incorrect."));
        }

        if (!user.isActive()) {
            if (user.getRole() == Role.JOURNALIST || user.getRole() == Role.EDITOR || user.getRole() == Role.SUPERVISOR) {
                return ResponseEntity.status(HttpStatus.FORBIDDEN)
                        .body(Map.of("message", "Votre compte agent (" + user.getRole().name() + ") est en attente de validation par l'administrateur. Veuillez patienter jusqu'à l'approbation de votre accréditation."));
            }
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(Map.of("message", "Ce compte est désactivé ou en attente d'approbation administrative."));
        }

        // Enregistrement de la session dans le journal de traçabilité (Règle Traçabilité Connexions)
        String ip = extractIp(request);
        String ua = request.getHeader("User-Agent");
        String device = extractDeviceType(ua);

        UserSessionLog session = UserSessionLog.builder()
                .userId(user.getId())
                .username(user.getUsername())
                .fullName(user.getFullName() != null ? user.getFullName() : user.getUsername())
                .role(user.getRole().name())
                .ipAddress(ip)
                .userAgent(ua != null && ua.length() > 500 ? ua.substring(0, 500) : ua)
                .deviceType(device)
                .loginTime(java.time.LocalDateTime.now())
                .status("ACTIVE")
                .build();
        UserSessionLog savedSession = userSessionLogRepository.save(session);

        String token = jwtUtils.generateToken(user.getUsername(), user.getRole().name());

        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, buildAuthCookie(token, request).toString())
                .body(new AuthResponse(
                        token,
                        user.getUsername(),
                        user.getEmail(),
                        user.getRole().name(),
                        user.getFullName() != null ? user.getFullName() : user.getUsername(),
                        user.getPicture(),
                        savedSession.getId()
                ));
    }

    // Déconnexion avec traçabilité de l'horodatage de fin de session
    @PostMapping("/auth/logout")
    public ResponseEntity<?> logout(@RequestBody(required = false) Map<String, Object> payload, HttpServletRequest request) {
        String username = null;
        Long sessionId = null;
        if (payload != null) {
            if (payload.get("username") != null) username = payload.get("username").toString();
            if (payload.get("sessionId") != null) {
                try {
                    sessionId = Long.valueOf(payload.get("sessionId").toString());
                } catch (Exception ignored) {}
            }
        }
        if (sessionId != null) {
            userSessionLogRepository.findById(sessionId).ifPresent(s -> {
                s.setLogoutTime(java.time.LocalDateTime.now());
                s.setStatus("CLOSED");
                userSessionLogRepository.save(s);
            });
        } else if (username != null && !username.isBlank()) {
            userSessionLogRepository.findFirstByUsernameAndStatusOrderByLoginTimeDesc(username, "ACTIVE").ifPresent(s -> {
                s.setLogoutTime(java.time.LocalDateTime.now());
                s.setStatus("CLOSED");
                userSessionLogRepository.save(s);
            });
        }
        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, buildLogoutCookie(request).toString())
                .body(Map.of("message", "Déconnexion enregistrée avec succès."));
    }

    // Connexion / Inscription rapide pour les lecteurs (Vérification OAuth 2.0 serveur Google / Facebook stricte)
    @PostMapping("/auth/social-login")
    public ResponseEntity<?> socialLogin(@RequestBody Map<String, String> payload, HttpServletRequest request) {
        String provider = payload.getOrDefault("provider", "GOOGLE").trim().toUpperCase();
        String accessToken = payload.get("accessToken");
        if (accessToken == null || accessToken.isBlank()) {
            accessToken = payload.get("token");
        }

        if (accessToken == null || accessToken.isBlank()) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(Map.of("message", "Jeton OAuth requis et vérifié auprès du fournisseur (Google ou Facebook)."));
        }

        String verifiedEmail = null;
        String verifiedName = null;
        String verifiedPicture = null;

        try {
            if ("GOOGLE".equals(provider)) {
                @SuppressWarnings("unchecked")
                Map<String, Object> googleProfile = restClient.get()
                        .uri("https://www.googleapis.com/oauth2/v3/userinfo")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + accessToken.trim())
                        .retrieve()
                        .body(Map.class);
                if (googleProfile == null || googleProfile.get("email") == null) {
                    return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                            .body(Map.of("message", "Jeton Google invalide ou expiré."));
                }
                Object emailVerifiedFlag = googleProfile.get("email_verified");
                if (emailVerifiedFlag instanceof Boolean && !((Boolean) emailVerifiedFlag)) {
                    return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                            .body(Map.of("message", "Votre adresse e-mail Google doit être vérifiée."));
                }
                verifiedEmail = googleProfile.get("email").toString().trim().toLowerCase();
                verifiedName = googleProfile.get("name") != null ? sanitizePlainText(googleProfile.get("name").toString()) : null;
                verifiedPicture = googleProfile.get("picture") != null ? googleProfile.get("picture").toString().trim() : null;
            } else if ("FACEBOOK".equals(provider)) {
                @SuppressWarnings("unchecked")
                Map<String, Object> fbProfile = restClient.get()
                        .uri("https://graph.facebook.com/me?fields=id,name,email,picture&access_token={token}", accessToken.trim())
                        .retrieve()
                        .body(Map.class);
                if (fbProfile == null || fbProfile.get("id") == null) {
                    return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                            .body(Map.of("message", "Jeton Facebook invalide ou expiré."));
                }
                String fbId = fbProfile.get("id").toString().trim();
                verifiedEmail = fbProfile.get("email") != null && !fbProfile.get("email").toString().isBlank()
                        ? fbProfile.get("email").toString().trim().toLowerCase()
                        : ("fb_" + fbId + "@facebook.lifechannelmedia.com");
                verifiedName = fbProfile.get("name") != null ? sanitizePlainText(fbProfile.get("name").toString()) : "Lecteur Facebook";
            } else {
                return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                        .body(Map.of("message", "Fournisseur OAuth non pris en charge."));
            }
        } catch (Exception ex) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(Map.of("message", "Échec de la vérification du jeton " + provider + ". Veuillez réessayer."));
        }

        User user = userRepository.findByEmailIgnoreCase(verifiedEmail).orElse(null);

        if (user == null) {
            String baseUsername = (verifiedName != null && !verifiedName.isBlank())
                    ? verifiedName.toLowerCase().replaceAll("[^a-z0-9]", "_")
                    : verifiedEmail.split("@")[0].replaceAll("[^a-z0-9]", "_");

            if (baseUsername.isBlank()) {
                baseUsername = "lecteur_" + UUID.randomUUID().toString().substring(0, 6);
            }

            String candidateUsername = baseUsername;
            int suffix = 1;
            while (userRepository.existsByUsername(candidateUsername)) {
                candidateUsername = baseUsername + "_" + suffix;
                suffix++;
            }

            user = User.builder()
                    .username(candidateUsername)
                    .fullName(verifiedName != null && !verifiedName.isBlank() ? verifiedName : candidateUsername)
                    .email(verifiedEmail)
                    .picture(isSafeMediaUrl(verifiedPicture) ? verifiedPicture : null)
                    .password(passwordEncoder.encode(UUID.randomUUID().toString()))
                    .role(Role.USER)
                    .active(true)
                    .emailVerified(true)
                    .build();

            userRepository.save(user);
        }

        // Protection anti-élévation : les comptes direction/admin doivent se connecter par identifiant + mot de passe BCrypt
        if (user.getRole() == Role.ADMIN || user.getRole() == Role.SUPER_ADMIN || user.getRole() == Role.SUPERVISOR) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(Map.of("message", "Les comptes de direction et d'administration doivent utiliser la connexion classique par mot de passe."));
        }

        if (!user.isActive()) {
            if (user.getRole() == Role.JOURNALIST || user.getRole() == Role.EDITOR) {
                return ResponseEntity.status(HttpStatus.FORBIDDEN)
                        .body(Map.of("message", "Votre compte agent (" + user.getRole().name() + ") est en attente d'activation par l'administrateur."));
            }
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(Map.of("message", "Ce compte est désactivé."));
        }

        String token = jwtUtils.generateToken(user.getUsername(), user.getRole().name());

        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, buildAuthCookie(token, request).toString())
                .body(Map.of(
                        "token", token,
                        "username", user.getUsername(),
                        "fullName", user.getFullName() != null ? user.getFullName() : user.getUsername(),
                        "email", user.getEmail(),
                        "role", user.getRole().name(),
                        "picture", user.getPicture() != null ? user.getPicture() : "",
                        "provider", provider
                ));
    }

    @GetMapping("/users/me")
    public ResponseEntity<?> getProfile(@AuthenticationPrincipal String username) {
        User user = userRepository.findByUsername(username).orElse(null);
        if (user == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("message", "Utilisateur non trouvé"));
        }
        return ResponseEntity.ok(Map.of(
                "id", user.getId(),
                "username", user.getUsername(),
                "fullName", user.getFullName() != null ? user.getFullName() : user.getUsername(),
                "email", user.getEmail(),
                "emailVerified", user.isEmailVerified(),
                "role", user.getRole().name(),
                "picture", user.getPicture() != null ? user.getPicture() : "",
                "createdAt", user.getCreatedAt()
        ));
    }

    // Mise à jour de la photo de profil et des informations de l'agent (Protection IDOR stricte)
    @PutMapping("/users/profile")
    public ResponseEntity<?> updateProfile(
            @RequestBody Map<String, String> payload,
            @AuthenticationPrincipal String authUsername) {
        if (authUsername == null || authUsername.isBlank()) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("message", "Authentification requise."));
        }
        User user = userRepository.findByUsername(authUsername).orElse(null);
        if (user == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("message", "Utilisateur non trouvé."));
        }
        if (payload.containsKey("fullName") && payload.get("fullName") != null && !payload.get("fullName").isBlank()) {
            String cleanName = sanitizePlainText(payload.get("fullName"));
            if (!cleanName.isBlank()) {
                user.setFullName(cleanName.length() > 120 ? cleanName.substring(0, 120) : cleanName);
            }
        }
        if (payload.containsKey("picture") && payload.get("picture") != null) {
            String pic = payload.get("picture").trim();
            if (!isSafeMediaUrl(pic)) {
                return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                        .body(Map.of("message", "URL de photo de profil non autorisée."));
            }
            user.setPicture(pic);
        }
        userRepository.save(user);
        return ResponseEntity.ok(Map.of(
                "message", "Profil mis à jour avec succès !",
                "username", user.getUsername(),
                "fullName", user.getFullName(),
                "picture", user.getPicture() != null ? user.getPicture() : ""
        ));
    }

    // Journal d'audit et traçabilité des connexions/déconnexions des agents (Admin / Direction uniquement)
    @GetMapping("/users/login-history")
    @PreAuthorize("hasRole('ADMIN') or hasRole('SUPER_ADMIN') or hasRole('SUPERVISOR')")
    public ResponseEntity<List<UserSessionLog>> getLoginHistory() {
        return ResponseEntity.ok(userSessionLogRepository.findAllByOrderByLoginTimeDesc());
    }

    // --- Endpoints d'administration (Jakob Nielsen & Africanews Access Control) ---

    // Récupérer la liste complète des utilisateurs (Admin et Fondateurs / Superviseurs en lecture seule)
    @GetMapping("/users")
    @PreAuthorize("hasRole('ADMIN') or hasRole('SUPER_ADMIN') or hasRole('SUPERVISOR')")
    public ResponseEntity<List<User>> getAllUsers() {
        return ResponseEntity.ok(userRepository.findAll());
    }

    // Activer / Désactiver un compte utilisateur (Admin seul)
    @PutMapping("/users/{id}/activate")
    @PreAuthorize("hasRole('ADMIN') or hasRole('SUPER_ADMIN')")
    public ResponseEntity<?> toggleActivation(@PathVariable Long id, @RequestParam boolean active) {
        User user = userRepository.findById(id).orElse(null);
        if (user == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("message", "Utilisateur introuvable"));
        }
        user.setActive(active);
        userRepository.save(user);
        if (active) {
            emailService.sendAccountConfirmationEmail(user.getEmail(), user.getFullName(), user.getRole().name(), true);
        }
        String action = active ? "activé" : "désactivé";
        return ResponseEntity.ok(Map.of("message", "Le compte utilisateur a été " + action + " avec succès."));
    }

    // Assigner / Modifier le rôle d'un compte (Admin seul)
    @PutMapping("/users/{id}/role")
    @PreAuthorize("hasRole('ADMIN') or hasRole('SUPER_ADMIN')")
    public ResponseEntity<?> changeUserRole(@PathVariable Long id, @RequestParam String role) {
        User user = userRepository.findById(id).orElse(null);
        if (user == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("message", "Utilisateur introuvable"));
        }
        try {
            Role newRole = Role.valueOf(role.toUpperCase());
            user.setRole(newRole);
            userRepository.save(user);
            return ResponseEntity.ok(Map.of("message", "Le rôle de l'utilisateur a été changé en " + newRole.name() + " avec succès."));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                    .body(Map.of("message", "Rôle spécifié invalide."));
        }
    }

    // Supprimer un compte (Admin seul)
    @DeleteMapping("/users/{id}")
    @PreAuthorize("hasRole('ADMIN') or hasRole('SUPER_ADMIN')")
    public ResponseEntity<?> deleteUser(@PathVariable Long id) {
        User user = userRepository.findById(id).orElse(null);
        if (user == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("message", "Utilisateur introuvable"));
        }
        userRepository.delete(user);
        return ResponseEntity.ok(Map.of("message", "Compte supprimé avec succès."));
    }
}
