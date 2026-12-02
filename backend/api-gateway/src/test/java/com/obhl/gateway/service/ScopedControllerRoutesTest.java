package com.obhl.gateway.service;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.fasterxml.jackson.databind.ObjectMapper;

import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.ClassPathScanningCandidateComponentProvider;
import org.springframework.core.annotation.AnnotatedElementUtils;
import org.springframework.core.type.filter.AnnotationTypeFilter;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.lang.reflect.Method;
import java.util.List;
import java.util.regex.Pattern;

class ScopedControllerRoutesTest {
    private static final Pattern LEAGUE_ROLE =
            Pattern.compile(
                    "'(?:LEAGUE_ADMIN|GM|GOALIE|REF(?:EREE)?|SCOREKEEPER|(?:GOALIE|REF|SCOREKEEPER)_COORDINATOR)'");
    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final LeagueScopeResolver resolver = new LeagueScopeResolver(jdbc);

    @Test
    void everyLeagueRoleHandlerResolvesTheCompetitionFromItsDeclaredInputs() throws Exception {
        when(jdbc.queryForList(anyString(), eq(Long.class), eq(7L))).thenReturn(List.of(42L));
        var scanner = new ClassPathScanningCandidateComponentProvider(false);
        scanner.addIncludeFilter(new AnnotationTypeFilter(RestController.class));
        int checked = 0;
        for (var bean : scanner.findCandidateComponents("com.obhl.gateway")) {
            Class<?> controller = Class.forName(bean.getBeanClassName());
            var root = AnnotatedElementUtils.findMergedAnnotation(controller, RequestMapping.class);
            for (var method : controller.getDeclaredMethods()) {
                var rule = AnnotatedElementUtils.findMergedAnnotation(method, PreAuthorize.class);
                if (rule == null)
                    rule =
                            AnnotatedElementUtils.findMergedAnnotation(
                                    controller, PreAuthorize.class);
                var mapping =
                        AnnotatedElementUtils.findMergedAnnotation(method, RequestMapping.class);
                if (mapping == null || rule == null || !LEAGUE_ROLE.matcher(rule.value()).find())
                    continue;
                for (String prefix : paths(root))
                    for (String suffix : paths(mapping)) {
                        String path =
                                (prefix + suffix)
                                        .replace("${api.v1.prefix}", "/api/v1")
                                        .replace("{slotId}", "7-REF-1")
                                        .replaceAll("\\{[^}]+}", "7");
                        var request =
                                new MockHttpServletRequest(
                                        mapping.method().length == 0
                                                ? "GET"
                                                : mapping.method()[0].name(),
                                        path);
                        var body = new ObjectMapper().createObjectNode();
                        for (var param : method.getParameters()) {
                            var query = param.getAnnotation(RequestParam.class);
                            if (query != null) {
                                String key =
                                        query.value().isEmpty() ? param.getName() : query.value();
                                if (key.equals("seasonId")) request.setParameter(key, "42");
                                if (key.equals("gameId")) request.setParameter(key, "7");
                            }
                            if (param.isAnnotationPresent(RequestBody.class)
                                    && resolver.needsBody(path)) {
                                for (Method getter : param.getType().getMethods()) {
                                    if (getter.getName().equals("getSeasonId"))
                                        body.put("seasonId", 42);
                                    if (getter.getName().equals("getGameId")) body.put("gameId", 7);
                                }
                            }
                        }
                        assertEquals(
                                42L,
                                resolver.resolve(request, body),
                                method.toGenericString() + " " + path);
                        checked++;
                    }
            }
        }
        assertTrue(checked > 20, "Expected to discover league-protected gateway routes");
    }

    private static List<String> paths(RequestMapping annotation) {
        return annotation == null || annotation.path().length == 0
                ? List.of("")
                : List.of(annotation.path());
    }
}
