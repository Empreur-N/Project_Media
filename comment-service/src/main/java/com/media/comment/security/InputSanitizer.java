package com.media.comment.security;

import java.util.regex.Pattern;

public final class InputSanitizer {

    private static final Pattern DANGEROUS_TAGS = Pattern.compile(
            "(?is)<\\s*(script|iframe|object|embed|style|svg)[^>]*>.*?<\\s*/\\s*\\1\\s*>");
    private static final Pattern ALL_HTML_TAGS = Pattern.compile("<[^>]*>");
    private static final Pattern DANGEROUS_PROTOCOLS = Pattern.compile("(?i)(javascript|vbscript|data\\s*:\\s*text/html)\\s*:");

    private InputSanitizer() {}

    public static String sanitizePlainText(String input) {
        if (input == null) return null;
        String clean = DANGEROUS_TAGS.matcher(input).replaceAll("");
        clean = ALL_HTML_TAGS.matcher(clean).replaceAll("");
        clean = DANGEROUS_PROTOCOLS.matcher(clean).replaceAll("");
        return clean.trim();
    }

    public static String sanitizeMediaUrl(String url) {
        if (url == null || url.isBlank()) return null;
        String trimmed = url.trim();
        String lower = trimmed.toLowerCase();
        if ((lower.startsWith("https://") || lower.startsWith("http://") || lower.startsWith("/api/medias/"))
                && !DANGEROUS_PROTOCOLS.matcher(trimmed).find()) {
            return trimmed;
        }
        return null;
    }
}
