package com.media.user.service;

import jakarta.mail.internet.MimeMessage;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Service;

@Service
public class EmailService {

    private static final Logger log = LoggerFactory.getLogger(EmailService.class);

    private final JavaMailSender mailSender;

    @Value("${spring.mail.username:lifechannelactualites@gmail.com}")
    private String fromEmail;

    @Value("${spring.mail.password:}")
    private String mailPassword;

    public EmailService(@Autowired(required = false) JavaMailSender mailSender) {
        this.mailSender = mailSender;
    }

    public boolean isSmtpConfigured() {
        return mailSender != null && mailPassword != null && !mailPassword.isBlank();
    }

    public boolean sendOtpEmail(String toEmail, String otpCode) {
        String subject = "[LIFE CHANNEL] Code de vérification d'inscription : " + otpCode;

        String htmlContent = """
            <!DOCTYPE html>
            <html>
            <head>
                <meta charset="utf-8">
                <style>
                    body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #0f172a; color: #f8fafc; padding: 20px; }
                    .card { max-width: 500px; margin: 0 auto; background: #1e293b; border-radius: 12px; padding: 32px; border: 1px solid #334155; }
                    .header { text-align: center; border-bottom: 2px solid #ef4444; padding-bottom: 16px; margin-bottom: 24px; }
                    .logo-text { font-size: 24px; font-weight: 900; color: #ffffff; letter-spacing: 1px; }
                    .logo-channel { color: #ef4444; }
                    .code-box { background: #0f172a; border: 2px dashed #f59e0b; border-radius: 8px; padding: 16px; text-align: center; margin: 24px 0; }
                    .otp-code { font-size: 36px; font-weight: bold; color: #fbbf24; letter-spacing: 6px; }
                    .info { font-size: 14px; line-height: 1.6; color: #94a3b8; }
                    .footer { text-align: center; font-size: 12px; color: #64748b; margin-top: 24px; border-top: 1px solid #334155; padding-top: 16px; }
                </style>
            </head>
            <body>
                <div class="card">
                    <div class="header">
                        <div class="logo-text">LIFE <span class="logo-channel">CHANNEL</span></div>
                        <p style="color: #94a3b8; font-size: 13px; margin-top: 4px;">Le Média Numérique Indépendant de la RDC</p>
                    </div>
                    <p class="info">Bonjour,</p>
                    <p class="info">Vous avez initié une inscription sur la plateforme <strong>LIFE CHANNEL</strong>. Voici votre code unique de vérification :</p>
                    <div class="code-box">
                        <div class="otp-code">%s</div>
                    </div>
                    <p class="info">Ce code expire dans <strong>10 minutes</strong>. Ne le partagez avec personne.</p>
                    <p class="info">Si vous n'êtes pas à l'origine de cette demande, vous pouvez ignorer cet e-mail en toute sécurité.</p>
                    <div class="footer">
                        &copy; 2026 LIFE CHANNEL MEDIA &bull; Kinshasa & Goma, RDC<br>
                        <a href="https://www.lifechannelmedia.com" style="color: #ef4444; text-decoration: none;">https://www.lifechannelmedia.com</a>
                    </div>
                </div>
            </body>
            </html>
            """.formatted(otpCode);

        return sendHtmlEmail(toEmail, subject, htmlContent);
    }

    public boolean sendAccountConfirmationEmail(String toEmail, String fullName, String role, boolean activated) {
        if (!isSmtpConfigured() || toEmail == null || toEmail.isBlank()) {
            return false;
        }
        String safeName = (fullName != null && !fullName.isBlank()) ? fullName : "Collaborateur";
        String subject = activated
                ? "[LIFE CHANNEL] Votre compte " + role + " est activé"
                : "[LIFE CHANNEL] Demande d'accréditation " + role + " enregistrée";

        String statusBody = activated
                ? "Votre compte <strong>" + role + "</strong> sur <strong>LIFE CHANNEL</strong> est désormais actif. Vous pouvez vous connecter dès maintenant sur <a href=\"https://www.lifechannelmedia.com/login\" style=\"color:#fbbf24;\">https://www.lifechannelmedia.com/login</a>."
                : "Votre demande de compte <strong>" + role + "</strong> a bien été enregistrée. Un administrateur de la rédaction doit l'activer avant votre première connexion.";

        String htmlContent = """
            <!DOCTYPE html>
            <html>
            <head><meta charset="utf-8"></head>
            <body style="font-family:Segoe UI,Tahoma,sans-serif;background:#0f172a;color:#f8fafc;padding:20px;">
                <div style="max-width:520px;margin:0 auto;background:#1e293b;border-radius:12px;padding:28px;border:1px solid #334155;">
                    <h2 style="margin:0 0 16px;color:#fbbf24;">LIFE CHANNEL MEDIA</h2>
                    <p style="color:#e2e8f0;font-size:14px;">Bonjour %s,</p>
                    <p style="color:#cbd5e1;font-size:14px;line-height:1.6;">%s</p>
                    <p style="color:#64748b;font-size:12px;margin-top:24px;border-top:1px solid #334155;padding-top:12px;">
                        LIFE CHANNEL &bull; Portail d'Information RDC &bull; https://www.lifechannelmedia.com
                    </p>
                </div>
            </body>
            </html>
            """.formatted(safeName, statusBody);

        return sendHtmlEmail(toEmail, subject, htmlContent);
    }

    private boolean sendHtmlEmail(String toEmail, String subject, String htmlContent) {
        if (!isSmtpConfigured()) {
            log.warn("[SMTP] Envoi non effectué vers {} : la variable d'environnement MAIL_PASSWORD n'est pas configurée.", toEmail);
            return false;
        }
        try {
            MimeMessage message = mailSender.createMimeMessage();
            MimeMessageHelper helper = new MimeMessageHelper(message, true, "UTF-8");
            helper.setTo(toEmail);
            helper.setSubject(subject);
            helper.setText(htmlContent, true);
            helper.setFrom(fromEmail != null && !fromEmail.isBlank() ? fromEmail : "lifechannelactualites@gmail.com", "LIFE CHANNEL");
            mailSender.send(message);
            log.info("[SMTP] E-mail envoyé avec succès à {}", toEmail);
            return true;
        } catch (Exception e) {
            log.error("[SMTP] Échec d'envoi vers {} : {}", toEmail, e.getMessage());
            return false;
        }
    }
}
