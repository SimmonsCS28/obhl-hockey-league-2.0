package com.obhl.league.observability;

import static org.junit.jupiter.api.Assertions.*;

import java.io.IOException;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.slf4j.MDC;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

class ServiceCorrelationTest {
    @Test
    void acceptsExactlyOneCanonicalV4AndRestoresContextEvenOnFailure() {
        String valid = UUID.randomUUID().toString();
        for (String supplied : new String[]{valid, "1-1-1-1-1", "person@example.test", "", "duplicate"}) {
            var request = new MockHttpServletRequest();
            if ("duplicate".equals(supplied)) {
                request.addHeader("X-Request-ID", valid);
                request.addHeader("X-Request-ID", valid);
            } else if (!supplied.isEmpty()) {
                request.addHeader("X-Request-ID", supplied);
            }
            assertThrows(IOException.class, () -> new ServiceCorrelation().doFilter(request,
                    new MockHttpServletResponse(), (req, res) -> {
                        String actual = MDC.get("obhl_request_id");
                        assertEquals(4, UUID.fromString(actual).version());
                        assertEquals(valid.equals(supplied), valid.equals(actual));
                        throw new IOException("synthetic");
                    }));
            assertNull(MDC.get("obhl_request_id"));
        }
    }
}
