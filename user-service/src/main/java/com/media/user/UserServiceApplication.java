package com.media.user;

import com.media.user.model.Role;
import com.media.user.model.User;
import com.media.user.repository.UserRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.cloud.client.discovery.EnableDiscoveryClient;
import org.springframework.context.annotation.Bean;
import org.springframework.security.crypto.password.PasswordEncoder;

@SpringBootApplication
@EnableDiscoveryClient
public class UserServiceApplication {
    public static void main(String[] args) {
        SpringApplication.run(UserServiceApplication.class, args);
    }

    @Bean
    public CommandLineRunner seedData(
            UserRepository userRepository,
            PasswordEncoder passwordEncoder,
            @Value("${app.initial-admin-password:}") String initialAdminPassword) {
        return args -> {
            // Aucun mot de passe par défaut n'est codé en dur.
            // Un compte admin initial n'est créé que si absent en base ET si INITIAL_ADMIN_PASSWORD est fourni via l'environnement.
            if (!userRepository.existsByUsername("admin")
                    && initialAdminPassword != null
                    && initialAdminPassword.length() >= 12) {
                User admin = User.builder()
                        .username("admin")
                        .email("admin@lifechannel.cd")
                        .password(passwordEncoder.encode(initialAdminPassword))
                        .role(Role.ADMIN)
                        .emailVerified(true)
                        .active(true)
                        .build();
                userRepository.save(admin);
                System.out.println("Compte Administrateur initial créé depuis la variable d'environnement.");
            }
        };
    }
}
