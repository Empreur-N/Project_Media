package com.media.comment.controller;

import com.media.comment.model.Comment;
import com.media.comment.model.CommentStatus;
import com.media.comment.repository.CommentRepository;
import com.media.comment.security.InputSanitizer;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/comments")
public class CommentController {

    private final CommentRepository commentRepository;

    public CommentController(CommentRepository commentRepository) {
        this.commentRepository = commentRepository;
    }

    // Récupérer les commentaires approuvés pour un article
    @GetMapping("/article/{articleId}")
    public ResponseEntity<List<Comment>> getCommentsByArticle(@PathVariable Long articleId) {
        List<Comment> comments = commentRepository.findByArticleIdAndStatusOrderByCreatedAtDesc(articleId, CommentStatus.APPROVED);
        return ResponseEntity.ok(comments);
    }

    // Publier un nouveau commentaire (Sanitization XSS & identité vérifiée)
    @PostMapping
    public ResponseEntity<?> createComment(
            @Valid @RequestBody Comment comment,
            @RequestHeader(value = "X-Auth-User", required = false) String authUser,
            @RequestHeader(value = "X-Auth-Role", required = false) String authRole) {
        if ("SUPERVISOR".equalsIgnoreCase(authRole)) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(Map.of("message", "Mode Lecture Seule (Fondateur / Superviseur) : publication de commentaire non autorisée."));
        }
        String cleanContent = InputSanitizer.sanitizePlainText(comment.getContent());
        if (cleanContent == null || cleanContent.isBlank()) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                    .body(Map.of("message", "Le commentaire ne peut pas être vide."));
        }
        comment.setContent(cleanContent);
        if (authUser != null && !authUser.isBlank()) {
            comment.setUsername(authUser);
        } else if (comment.getUsername() != null) {
            comment.setUsername(InputSanitizer.sanitizePlainText(comment.getUsername()));
        }
        if (authRole != null && !authRole.isBlank()) {
            comment.setUserRole(authRole);
        } else if (comment.getUserRole() != null) {
            comment.setUserRole(InputSanitizer.sanitizePlainText(comment.getUserRole()));
        }
        if (comment.getAuthorName() == null || comment.getAuthorName().trim().isEmpty()) {
            comment.setAuthorName(comment.getUsername());
        } else {
            comment.setAuthorName(InputSanitizer.sanitizePlainText(comment.getAuthorName()));
        }
        comment.setStatus(CommentStatus.APPROVED); // Approuvé par défaut
        comment.setFlagCount(0);
        if (comment.getLikesCount() < 0) {
            comment.setLikesCount(0);
        }
        Comment saved = commentRepository.save(comment);
        return ResponseEntity.status(HttpStatus.CREATED).body(saved);
    }

    // Aimer un commentaire (Like)
    @PostMapping("/{id}/like")
    public ResponseEntity<?> likeComment(@PathVariable Long id) {
        Comment comment = commentRepository.findById(id).orElse(null);
        if (comment == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("message", "Commentaire non trouvé"));
        }
        comment.setLikesCount(comment.getLikesCount() + 1);
        Comment saved = commentRepository.save(comment);
        return ResponseEntity.ok(Map.of("likesCount", saved.getLikesCount()));
    }

    // Supprimer/Désactiver son propre commentaire (Soft Delete avec protection IDOR)
    @DeleteMapping("/{id}")
    public ResponseEntity<?> deleteComment(
            @PathVariable Long id,
            @RequestHeader(value = "X-Auth-User", required = false) String authUser,
            @RequestHeader(value = "X-Auth-Role", required = false) String authRole) {
        Comment comment = commentRepository.findById(id).orElse(null);
        if (comment == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("message", "Commentaire non trouvé"));
        }

        boolean isModerator = authRole != null && (authRole.equalsIgnoreCase("ADMIN")
                || authRole.equalsIgnoreCase("SUPER_ADMIN")
                || authRole.equalsIgnoreCase("EDITOR"));
        boolean isOwner = authUser != null && comment.getUsername() != null
                && comment.getUsername().equalsIgnoreCase(authUser);

        if (!isModerator && !isOwner) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(Map.of("message", "Accès refusé : vous ne pouvez supprimer que vos propres commentaires."));
        }

        comment.setStatus(CommentStatus.DELETED);
        commentRepository.save(comment);

        return ResponseEntity.ok(Map.of("message", "Commentaire supprimé avec succès"));
    }

    // Signaler un commentaire abusif
    @PostMapping("/{id}/flag")
    public ResponseEntity<?> flagComment(@PathVariable Long id) {
        Comment comment = commentRepository.findById(id).orElse(null);
        if (comment == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("message", "Commentaire non trouvé"));
        }

        comment.setFlagCount(comment.getFlagCount() + 1);
        
        // Règle automatique : si plus de 5 signalements, l'article passe à PENDING (caché du public)
        if (comment.getFlagCount() >= 5) {
            comment.setStatus(CommentStatus.PENDING);
        }

        commentRepository.save(comment);
        return ResponseEntity.ok(Map.of(
                "message", "Commentaire signalé avec succès",
                "flagCount", comment.getFlagCount(),
                "status", comment.getStatus().name()
        ));
    }

    // Récupérer les commentaires nécessitant modération (signalés, ou PENDING)
    @GetMapping("/moderation")
    public ResponseEntity<List<Comment>> getCommentsForModeration() {
        // Renvoie les commentaires ayant reçu au moins 1 signalement
        List<Comment> flagged = commentRepository.findByFlagCountGreaterThanOrderByFlagCountDesc(0);
        return ResponseEntity.ok(flagged);
    }

    // Modérer un commentaire (Approuver ou Rejeter)
    @PutMapping("/{id}/moderate")
    public ResponseEntity<?> moderateComment(
            @PathVariable Long id,
            @RequestParam CommentStatus action,
            @RequestHeader(value = "X-Auth-Role", required = false) String authRole) {
        if ("SUPERVISOR".equalsIgnoreCase(authRole)) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(Map.of("message", "Mode Lecture Seule (Fondateur / Superviseur) : modération non autorisée."));
        }
        
        Comment comment = commentRepository.findById(id).orElse(null);
        if (comment == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("message", "Commentaire non trouvé"));
        }

        if (action != CommentStatus.APPROVED && action != CommentStatus.REJECTED && action != CommentStatus.DELETED) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                    .body(Map.of("message", "Action de modération invalide"));
        }

        comment.setStatus(action);
        if (action == CommentStatus.APPROVED) {
            comment.setFlagCount(0); // Réinitialiser le compteur sur approbation
        }

        commentRepository.save(comment);
        return ResponseEntity.ok(Map.of(
                "message", "Commentaire modéré avec succès",
                "newStatus", comment.getStatus().name()
        ));
    }
}
