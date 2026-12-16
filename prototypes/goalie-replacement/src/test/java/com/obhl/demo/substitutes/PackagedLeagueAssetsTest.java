package com.obhl.demo.substitutes;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.jar.JarFile;

import static org.junit.jupiter.api.Assertions.*;

class PackagedLeagueAssetsTest {
    @Test void installedAppContainsLeagueStylesBrandImagesAndFonts() throws IOException {
        Path frontend = Path.of("../../frontend/src");
        Path fonts = Path.of("../obhl-web-assets/fonts");

        try (var jar = new JarFile(System.getProperty("obhl.installedJar"))) {
            for (String resource : List.of("styles/theme.css", "styles/obi.css", "index.css", "App.css",
                    "components/common/UserPill.css", "components/coordinator/Coordinator.css",
                    "assets/images/buzzard-logo.png", "assets/images/buzzard-banner.png", "assets/images/Hg5oI1.jpg")) {
                assertPackagedCopy(jar, "web/brand/site/" + resource, frontend.resolve(resource));
            }
            for (String resource : List.of("fonts.css", "Saira-OFL.txt", "SairaCondensed-OFL.txt",
                    "Saira_400Regular.ttf", "Saira_500Medium.ttf", "Saira_600SemiBold.ttf", "Saira_700Bold.ttf",
                    "SairaCondensed_500Medium.ttf", "SairaCondensed_600SemiBold.ttf", "SairaCondensed_700Bold.ttf",
                    "SairaCondensed_800ExtraBold.ttf", "SairaCondensed_900Black.ttf")) {
                assertPackagedCopy(jar, "web/brand/fonts/" + resource, fonts.resolve(resource));
            }
        }
    }

    private static void assertPackagedCopy(JarFile jar, String name, Path source) throws IOException {
        var entry = jar.getJarEntry(name);
        assertNotNull(entry, () -> "Missing installed resource: " + name);
        assertTrue(entry.getSize() > 0, () -> "Empty installed resource: " + name);
        try (var in = jar.getInputStream(entry)) {
            assertArrayEquals(Files.readAllBytes(source), in.readAllBytes(), name);
        }
    }
}
