package com.media.user.controller;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import java.util.Map;
import java.util.stream.Collectors;

@RestControllerAdvice
public class GlobalExceptionHandler {

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<Map<String, String>> handleValidationErrors(MethodArgumentNotValidException ex) {
        String details = ex.getBindingResult().getFieldErrors().stream()
                .map(err -> {
                    String field = switch (err.getField()) {
                        case "username" -> "Identifiant (3 à 50 caractères)";
                        case "email" -> "Adresse e-mail valide requise";
                        case "password" -> "Mot de passe (minimum 6 caractères)";
                        case "otpCode" -> "Code OTP (6 chiffres)";
                        default -> err.getField();
                    };
                    return field;
                })
                .distinct()
                .collect(Collectors.joining(", "));

        String message = details.isBlank()
                ? "Veuillez vérifier les champs saisis dans le formulaire."
                : "Champs invalides : " + details + ".";
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(Map.of("message", message));
    }
}
