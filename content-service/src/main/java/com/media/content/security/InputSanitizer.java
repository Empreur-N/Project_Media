package com.media.content.security;

import java.util.regex.Pattern;

public final class InputSanitizer {

    private static final Pattern DANGEROUS_TAGS = Pattern.compile(
            "(?is)<\\s*(script|iframe|object|embed|applet|form|input|button|meta|link|style|svg|math|base)[^>]*>.*?<\\s*/\\s*\\1\\s*>|<\\s*(script|iframe|object|embed|applet|form|input|button|meta|link|style|svg|math|base)[^>]*?/?>");
    private static final Pattern ALL_HTML_TAGS = Pattern.compile("<[^>]*>");
    private static final Pattern EVENT_HANDLERS = Pattern.compile("(?i)\\bon[a-z]+\\s*=\\s*(\"[^\"]*\"|'[^']*'|[^\\s>]+)");
    private static final Pattern DANGEROUS_PROTOCOLS = Pattern.compile("(?i)(javascript|vbscript|data\\s*:\\s*text/html)\\s*:");

    private InputSanitizer() {}

    public static String sanitizePlainText(String input) {
        if (input == null) return null;
        String clean = DANGEROUS_TAGS.matcher(input).replaceAll("");
        clean = ALL_HTML_TAGS.matcher(clean).replaceAll("");
        clean = DANGEROUS_PROTOCOLS.matcher(clean).replaceAll("");
        return clean.trim();
    }

    public static String sanitizeArticleBody(String input) {
        if (input == null) return null;
        String clean = DANGEROUS_TAGS.matcher(input).replaceAll("");
        clean = EVENT_HANDLERS.matcher(clean).replaceAll("");
        clean = DANGEROUS_PROTOCOLS.matcher(clean).replaceAll("");
        // Strip remaining raw HTML tags while preserving plain text and line breaks
        clean = ALL_HTML_TAGS.matcher(clean).replaceAll("");
        return clean.trim();
    }

    public static String sanitizeMediaUrl(String url) {
        if (url == null || url.isBlank()) return "";
        String trimmed = url.trim();
        String lower = trimmed.toLowerCase();
        if (lower.startsWith("https://") || lower.startsWith("http://") || lower.startsWith("/api/medias/")) {
            if (!DANGEROUS_PROTOCOLS.matcher(trimmed).find()) {
                return trimmed;
            }
        }
        return "";
    }
}
