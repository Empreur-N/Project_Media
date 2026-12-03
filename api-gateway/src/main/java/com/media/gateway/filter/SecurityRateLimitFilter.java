package com.media.gateway.filter;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.cloud.gateway.filter.GatewayFilterChain;
import org.springframework.cloud.gateway.filter.GlobalFilter;
import org.springframework.core.Ordered;
import org.springframework.core.io.buffer.DataBuffer;
import org.springframework.http.HttpCookie;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.server.reactive.ServerHttpRequest;
import org.springframework.http.server.reactive.ServerHttpResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ServerWebExchange;
import reactor.core.publisher.Mono;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Base64;
import java.util.Deque;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

@Component
public class SecurityRateLimitFilter implements GlobalFilter, Ordered {

    public static final String AUTH_COOKIE_NAME = "LC_AUTH_TOKEN";
    public static final String HEADER_AUTH_USER = "X-Auth-User";
    public static final String HEADER_AUTH_ROLE = "X-Auth-Role";

    private static final Set<String> ADMIN_WRITE_ROLES = Set.of("ADMIN", "SUPER_ADMIN");
    private static final Set<String> ADMIN_READ_ROLES = Set.of("ADMIN", "SUPER_ADMIN", "SUPERVISOR");
    private static final Set<String> EDITOR_WRITE_ROLES = Set.of("EDITOR", "ADMIN", "SUPER_ADMIN");
    private static final Set<String> EDITOR_READ_ROLES = Set.of("EDITOR", "ADMIN", "SUPER_ADMIN", "SUPERVISOR");
    private static final Set<String> STAFF_WRITE_ROLES = Set.of("JOURNALIST", "EDITOR", "ADMIN", "SUPER_ADMIN");
    private static final Set<String> STAFF_READ_ROLES = Set.of("JOURNALIST", "EDITOR", "ADMIN", "SUPER_ADMIN", "SUPERVISOR");

    private final byte[] jwtSecretBytes;
    private final ObjectMapper objectMapper = new ObjectMapper();
    private final ConcurrentHashMap<String, Deque<Long>> rateBuckets = new ConcurrentHashMap<>();
    private final AtomicInteger cleanupCounter = new AtomicInteger(0);

    public SecurityRateLimitFilter(@Value("${jwt.secret}") String jwtSecret) {
        if (jwtSecret == null || jwtSecret.trim().length() < 32) {
            throw new IllegalStateException("La variable d'environnement JWT_SECRET doit être définie (minimum 32 caractères).");
        }
        this.jwtSecretBytes = jwtSecret.trim().getBytes(StandardCharsets.UTF_8);
    }

    @Override
    public int getOrder() {
        return -100;
    }

    @Override
    public Mono<Void> filter(ServerWebExchange exchange, GatewayFilterChain chain) {
        ServerHttpRequest request = exchange.getRequest();
        HttpMethod method = request.getMethod();
        String path = request.getURI().getPath();

        // Always allow CORS preflight
        if (HttpMethod.OPTIONS.equals(method)) {
            return chain.filter(exchange);
        }

        String clientIp = extractClientIp(request);

        // 1. Rate Limiting (OWASP Brute-Force & Abuse Protection)
        RateLimitDecision rl = checkRateLimit(clientIp, method, path);
        if (!rl.allowed) {
            return writeJsonError(exchange, HttpStatus.TOO_MANY_REQUESTS,
                    "Trop de tentatives effectuées. Veuillez patienter avant de réessayer.",
                    rl.retryAfterSeconds);
        }

        // 2. Extract and verify JWT (Cookie HttpOnly first, then Bearer header fallback)
        String token = extractToken(request);
        JwtClaims claims = (token != null) ? verifyJwt(token) : null;

        // 3. Enforce Role-Based Access Control (OWASP Broken Access Control)
        // Strict Read-Only enforcement for SUPERVISOR (Fondateurs / Superviseurs)
        if (claims != null && "SUPERVISOR".equals(claims.role)
                && !HttpMethod.GET.equals(method) && !HttpMethod.HEAD.equals(method)) {
            boolean allowedSupervisorPost = HttpMethod.POST.equals(method) && (
                    path.equals("/api/auth/logout")
                    || path.equals("/api/analytics/track")
                    || path.equals("/api/notifications/messages")
                    || path.matches("^/api/notifications/messages/[^/]+/replies$")
            );
            boolean allowedSupervisorPut = HttpMethod.PUT.equals(method)
                    && path.matches("^/api/notifications/[^/]+/read$");

            if (!allowedSupervisorPost && !allowedSupervisorPut) {
                return writeJsonError(exchange, HttpStatus.FORBIDDEN,
                        "Mode Lecture Seule (Fondateur / Superviseur) : aucune action de publication, modification ou suppression n'est autorisée pour ce compte.", 0);
            }
        }

        AccessRequirement req = resolveAccessRequirement(method, path, request);
        if (req.requiresAuth) {
            if (claims == null) {
                return writeJsonError(exchange, HttpStatus.UNAUTHORIZED,
                        "Authentification requise pour accéder à cette ressource.", 0);
            }
            if (req.allowedRoles != null && !req.allowedRoles.contains(claims.role)) {
                return writeJsonError(exchange, HttpStatus.FORBIDDEN,
                        "Accès refusé : privilèges insuffisants pour cette action.", 0);
            }
        }

        // 4. Strip any spoofed internal headers and propagate cryptographically verified identity
        ServerHttpRequest.Builder mutatedBuilder = request.mutate()
                .headers(headers -> {
                    headers.remove(HEADER_AUTH_USER);
                    headers.remove(HEADER_AUTH_ROLE);
                });

        if (claims != null) {
            mutatedBuilder.header(HEADER_AUTH_USER, claims.username);
            mutatedBuilder.header(HEADER_AUTH_ROLE, claims.role);
        }

        return chain.filter(exchange.mutate().request(mutatedBuilder.build()).build());
    }

    private AccessRequirement resolveAccessRequirement(HttpMethod method, String path, ServerHttpRequest request) {
        boolean isGet = HttpMethod.GET.equals(method);
        boolean isPost = HttpMethod.POST.equals(method);
        boolean isPut = HttpMethod.PUT.equals(method);
        boolean isDelete = HttpMethod.DELETE.equals(method);

        // Auth endpoints are public (rate limited above)
        if (path.startsWith("/api/auth/")) {
            return AccessRequirement.PUBLIC;
        }

        // Users service
        if (path.startsWith("/api/users")) {
            if (path.equals("/api/users/me") || path.equals("/api/users/profile")) {
                return AccessRequirement.AUTHENTICATED;
            }
            if (isGet) {
                // GET /api/users, GET /api/users/login-history -> Admin & Fondateurs (Lecture seule)
                return AccessRequirement.roles(ADMIN_READ_ROLES);
            }
            // PUT /api/users/{id}/activate, /role, DELETE -> Admin uniquement
            return AccessRequirement.roles(ADMIN_WRITE_ROLES);
        }

        // Content service
        if (path.startsWith("/api/contents")) {
            if (path.startsWith("/api/contents/rss") || path.equals("/api/contents/sitemap.xml")
                    || path.equals("/api/contents/social-sync/status")) {
                return AccessRequirement.PUBLIC;
            }
            if (path.equals("/api/contents/audit") || path.matches("^/api/contents/articles/[^/]+/audit$")) {
                return AccessRequirement.roles(EDITOR_READ_ROLES);
            }
            if (path.startsWith("/api/contents/social-sync")) {
                return AccessRequirement.roles(EDITOR_WRITE_ROLES);
            }
            if (path.matches("^/api/contents/articles/[^/]+/review$")) {
                return AccessRequirement.roles(EDITOR_WRITE_ROLES);
            }
            if (path.startsWith("/api/contents/articles/author/")) {
                return AccessRequirement.roles(STAFF_READ_ROLES);
            }
            if (isGet && (path.equals("/api/contents/articles") || path.matches("^/api/contents/articles/[^/]+$"))) {
                String statusParam = request.getQueryParams().getFirst("status");
                if (statusParam != null && !statusParam.isBlank() && !"PUBLISHED".equalsIgnoreCase(statusParam)) {
                    return AccessRequirement.roles(STAFF_READ_ROLES);
                }
                return AccessRequirement.PUBLIC;
            }
            // POST /articles, PUT /articles/{id}, POST /publish, POST /submit, PUT /archive, DELETE
            return AccessRequirement.roles(STAFF_WRITE_ROLES);
        }

        // Media service
        if (path.startsWith("/api/medias")) {
            if (isGet) {
                return AccessRequirement.PUBLIC;
            }
            // POST /api/medias/upload requires valid authenticated user (non-SUPERVISOR)
            return AccessRequirement.AUTHENTICATED;
        }

        // Comment service
        if (path.startsWith("/api/comments")) {
            if (isGet && path.startsWith("/api/comments/article/")) {
                return AccessRequirement.PUBLIC;
            }
            if (isPost && (path.matches("^/api/comments/[^/]+/like$") || path.matches("^/api/comments/[^/]+/flag$"))) {
                return AccessRequirement.PUBLIC;
            }
            if (path.equals("/api/comments/moderation")) {
                return AccessRequirement.roles(EDITOR_READ_ROLES);
            }
            if (path.matches("^/api/comments/[^/]+/moderate$")) {
                return AccessRequirement.roles(EDITOR_WRITE_ROLES);
            }
            // POST /api/comments and DELETE /api/comments/{id}
            return AccessRequirement.AUTHENTICATED;
        }

        // Live service (Journalistes, Éditeurs et Administrateurs peuvent programmer et piloter un direct)
        if (path.startsWith("/api/lives")) {
            if (isGet) {
                return AccessRequirement.PUBLIC;
            }
            return AccessRequirement.roles(STAFF_WRITE_ROLES);
        }

        // Podcast service
        if (path.startsWith("/api/podcasts")) {
            if (isGet) {
                return AccessRequirement.PUBLIC;
            }
            return AccessRequirement.roles(EDITOR_WRITE_ROLES);
        }

        // Notification & Internal Messaging service
        if (path.startsWith("/api/notifications")) {
            if (path.startsWith("/api/notifications/messages") || path.startsWith("/api/notifications/internal")) {
                if (isPut && path.endsWith("/resolve")) {
                    return AccessRequirement.roles(EDITOR_WRITE_ROLES);
                }
                return AccessRequirement.roles(STAFF_READ_ROLES);
            }
            if (isPost && (path.equals("/api/notifications/breaking") || path.equals("/api/notifications/broadcast"))) {
                return AccessRequirement.roles(EDITOR_WRITE_ROLES);
            }
            if (isGet && path.equals("/api/notifications/stream")) {
                return AccessRequirement.PUBLIC;
            }
            // GET /api/notifications et PUT /api/notifications/{id}/read nécessitent une authentification
            return AccessRequirement.AUTHENTICATED;
        }

        // Advertisement & Payments service
        if (path.startsWith("/api/ads")) {
            if (isGet && path.equals("/api/ads/active")) {
                return AccessRequirement.PUBLIC;
            }
            if (isPost && (path.matches("^/api/ads/[^/]+/click$") || path.equals("/api/ads/payments/webhook"))) {
                return AccessRequirement.PUBLIC;
            }
            if (isPost && path.equals("/api/ads/payments/initiate")) {
                return AccessRequirement.AUTHENTICATED;
            }
            if (isGet) {
                // GET /api/ads, GET /api/ads/payments -> Admin & Fondateurs (Lecture seule)
                return AccessRequirement.roles(ADMIN_READ_ROLES);
            }
            // POST /api/ads, POST /api/ads/payments/{id}/confirm -> Admin uniquement
            return AccessRequirement.roles(ADMIN_WRITE_ROLES);
        }

        // Search service
        if (path.startsWith("/api/search")) {
            if (isGet) {
                return AccessRequirement.PUBLIC;
            }
            return AccessRequirement.roles(ADMIN_WRITE_ROLES);
        }

        // Analytics service
        if (path.startsWith("/api/analytics")) {
            return AccessRequirement.PUBLIC;
        }

        // Default: public GET, authenticated write
        return isGet ? AccessRequirement.PUBLIC : AccessRequirement.AUTHENTICATED;
    }

    private RateLimitDecision checkRateLimit(String ip, HttpMethod method, String path) {
        if (cleanupCounter.incrementAndGet() % 500 == 0) {
            pruneOldBuckets();
        }

        // Skip rate limiting for static media reads and SSE stream
        if (HttpMethod.GET.equals(method) && (path.startsWith("/api/medias/files/") || path.equals("/api/notifications/stream"))) {
            return RateLimitDecision.ALLOW;
        }

        String bucketKey;
        int limit;
        long windowMs;

        if (HttpMethod.POST.equals(method) && path.equals("/api/auth/login")) {
            bucketKey = "login:" + ip;
            limit = 5;
            windowMs = 60_000L; // 5 login attempts per minute per IP
        } else if (HttpMethod.POST.equals(method) && (path.equals("/api/auth/send-otp")
                || path.contains("reset-password") || path.contains("forgot-password"))) {
            bucketKey = "otp:" + ip;
            limit = 3;
            windowMs = 300_000L; // 3 OTP / reset requests per 5 minutes per IP
        } else if (HttpMethod.POST.equals(method) && (path.startsWith("/api/auth/register") || path.equals("/api/auth/social-login"))) {
            bucketKey = "register:" + ip;
            limit = 10;
            windowMs = 600_000L; // 10 registrations per 10 minutes per IP
        } else if (HttpMethod.POST.equals(method) && path.equals("/api/comments")) {
            bucketKey = "comment:" + ip;
            limit = 20;
            windowMs = 60_000L; // 20 comments per minute per IP
        } else {
            bucketKey = "global:" + ip;
            limit = 180;
            windowMs = 60_000L; // 180 API requests per minute per IP
        }

        long now = System.currentTimeMillis();
        Deque<Long> timestamps = rateBuckets.computeIfAbsent(bucketKey, k -> new ArrayDeque<>());
        synchronized (timestamps) {
            while (!timestamps.isEmpty() && (now - timestamps.peekFirst()) > windowMs) {
                timestamps.pollFirst();
            }
            if (timestamps.size() >= limit) {
                long oldest = timestamps.peekFirst();
                long retryAfterSec = Math.max(1L, (windowMs - (now - oldest)) / 1000L);
                return RateLimitDecision.deny(retryAfterSec);
            }
            timestamps.addLast(now);
        }
        return RateLimitDecision.ALLOW;
    }

    private void pruneOldBuckets() {
        long cutoff = System.currentTimeMillis() - 600_000L;
        rateBuckets.entrySet().removeIf(entry -> {
            Deque<Long> q = entry.getValue();
            synchronized (q) {
                while (!q.isEmpty() && q.peekFirst() < cutoff) {
                    q.pollFirst();
                }
                return q.isEmpty();
            }
        });
    }

    private String extractClientIp(ServerHttpRequest request) {
        String realIp = request.getHeaders().getFirst("X-Real-IP");
        if (realIp != null && !realIp.isBlank()) {
            return realIp.trim();
        }
        String xff = request.getHeaders().getFirst("X-Forwarded-For");
        if (xff != null && !xff.isBlank()) {
            return xff.split(",")[0].trim();
        }
        if (request.getRemoteAddress() != null && request.getRemoteAddress().getAddress() != null) {
            return request.getRemoteAddress().getAddress().getHostAddress();
        }
        return "unknown";
    }

    private String extractToken(ServerHttpRequest request) {
        // 1. Prefer HttpOnly Cookie
        HttpCookie cookie = request.getCookies().getFirst(AUTH_COOKIE_NAME);
        if (cookie != null && cookie.getValue() != null && !cookie.getValue().isBlank()) {
            return cookie.getValue().trim();
        }
        // 2. Fallback to Authorization Bearer header
        String authHeader = request.getHeaders().getFirst(HttpHeaders.AUTHORIZATION);
        if (authHeader != null && authHeader.startsWith("Bearer ")) {
            String candidate = authHeader.substring(7).trim();
            if (!candidate.isBlank() && candidate.chars().filter(ch -> ch == '.').count() == 2) {
                return candidate;
            }
        }
        return null;
    }

    private JwtClaims verifyJwt(String token) {
        try {
            String[] parts = token.split("\\.");
            if (parts.length != 3) {
                return null;
            }
            String signingInput = parts[0] + "." + parts[1];
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(jwtSecretBytes, "HmacSHA256"));
            byte[] expectedSig = mac.doFinal(signingInput.getBytes(StandardCharsets.UTF_8));
            byte[] actualSig = Base64.getUrlDecoder().decode(parts[2]);

            if (!MessageDigest.isEqual(expectedSig, actualSig)) {
                return null;
            }

            byte[] payloadBytes = Base64.getUrlDecoder().decode(parts[1]);
            JsonNode payload = objectMapper.readTree(payloadBytes);

            if (payload.has("exp")) {
                long exp = payload.get("exp").asLong();
                if (Instant.now().getEpochSecond() >= exp) {
                    return null;
                }
            }

            String sub = payload.has("sub") ? payload.get("sub").asText() : null;
            String role = payload.has("role") ? payload.get("role").asText() : "USER";
            if (sub == null || sub.isBlank()) {
                return null;
            }
            return new JwtClaims(sub, role.toUpperCase());
        } catch (Exception e) {
            return null;
        }
    }

    private Mono<Void> writeJsonError(ServerWebExchange exchange, HttpStatus status, String message, long retryAfterSec) {
        ServerHttpResponse response = exchange.getResponse();
        response.setStatusCode(status);
        response.getHeaders().setContentType(MediaType.APPLICATION_JSON);
        if (retryAfterSec > 0) {
            response.getHeaders().set("Retry-After", String.valueOf(retryAfterSec));
        }
        String safeMsg = message.replace("\"", "'");
        byte[] bytes = ("{\"message\":\"" + safeMsg + "\"}").getBytes(StandardCharsets.UTF_8);
        DataBuffer buffer = response.bufferFactory().wrap(bytes);
        return response.writeWith(Mono.just(buffer));
    }

    private record JwtClaims(String username, String role) {}

    private record AccessRequirement(boolean requiresAuth, Set<String> allowedRoles) {
        static final AccessRequirement PUBLIC = new AccessRequirement(false, null);
        static final AccessRequirement AUTHENTICATED = new AccessRequirement(true, null);

        static AccessRequirement roles(Set<String> roles) {
            return new AccessRequirement(true, roles);
        }
    }

    private record RateLimitDecision(boolean allowed, long retryAfterSeconds) {
        static final RateLimitDecision ALLOW = new RateLimitDecision(true, 0);

        static RateLimitDecision deny(long retryAfterSeconds) {
            return new RateLimitDecision(false, retryAfterSeconds);
        }
    }
}
