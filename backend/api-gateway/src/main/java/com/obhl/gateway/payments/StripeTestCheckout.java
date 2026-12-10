package com.obhl.gateway.payments;

import static java.nio.charset.StandardCharsets.UTF_8;

import com.fasterxml.jackson.databind.*;
import java.io.IOException;
import java.net.*;
import java.net.http.*;
import java.time.Duration;
import java.util.*;
import java.util.stream.Collectors;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** Hosted, card-only Checkout in a Stripe sandbox. The application has no configurable API origin. */
final class StripeTestCheckout implements CheckoutProvider {
    static final String VERSION = "2026-11-18.endive";
    private static final String RETURN = "http://127.0.0.1:18373/account/payments";
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(4))
            .followRedirects(HttpClient.Redirect.NEVER).build();
    private final ObjectMapper json;
    private final String key;
    private final URI endpoint;

    StripeTestCheckout(ObjectMapper json, String key) {
        this(json,key,null);
    }

    // Only the JUnit fixture uses this overload. No environment variable can select another host.
    StripeTestCheckout(ObjectMapper json, String key, Integer fixturePort) {
        if (!key.matches("(sk|rk)_test_[a-zA-Z0-9]{16,}") ||
                (fixturePort != null && !key.equals("sk_test_offlineFixtureOnly1234")))
            throw new IllegalArgumentException("Stripe Checkout requires a sandbox secret or restricted test key");
        this.json = json;
        this.key = key;
        this.endpoint = URI.create((fixturePort == null ? "https://api.stripe.com" :
                "http://127.0.0.1:" + fixturePort) + "/v1/checkout/sessions");
    }

    public String mode() { return "stripe-test"; }

    public Session create(UUID reference, int cents, UUID proof) {
        var fields = new TreeMap<String,String>();
        fields.put("mode","payment");
        fields.put("adaptive_pricing[enabled]","false");
        fields.put("metadata[obhl_reservation]",proof.toString());
        fields.put("payment_method_types[0]","card");
        fields.put("client_reference_id",reference.toString());
        fields.put("line_items[0][price_data][currency]","usd");
        fields.put("line_items[0][price_data][unit_amount]",Integer.toString(cents));
        fields.put("line_items[0][price_data][product_data][name]","OBHL practice fee " + reference.toString().substring(0,8));
        fields.put("line_items[0][quantity]","1");
        fields.put("success_url",RETURN + "?return=success&attempt=" + reference);
        fields.put("cancel_url",RETURN + "?return=cancel&attempt=" + reference);
        String form = fields.entrySet().stream()
                .map(e -> URLEncoder.encode(e.getKey(),UTF_8) + "=" + URLEncoder.encode(e.getValue(),UTF_8))
                .collect(Collectors.joining("&"));
        var request = HttpRequest.newBuilder(endpoint)
                .header("Idempotency-Key","obhl-checkout-" + reference)
                .header("Content-Type","application/x-www-form-urlencoded")
                .POST(HttpRequest.BodyPublishers.ofString(form));
        var result = send(request);
        if (!reference.equals(result.reference()) || result.cents()!=cents || !proof.equals(result.proof())) throw unavailable();
        return result;
    }

    public Session retrieve(String id) {
        if (!testId(id)) throw unavailable();
        var result = send(HttpRequest.newBuilder(URI.create(endpoint + "/" + id)).GET());
        if (!result.id().equals(id)) throw unavailable();
        return result;
    }

    static boolean testId(String id) {
        return id != null && id.matches("cs_test_[A-Za-z0-9]{8,200}");
    }

    private Session send(HttpRequest.Builder builder) {
        try {
            HttpRequest request = builder.timeout(Duration.ofSeconds(10))
                    .header("Stripe-Version",VERSION).header("Authorization","Bearer " + key).build();
            var response = http.send(request,HttpResponse.BodyHandlers.ofByteArray());
            if (response.statusCode()!=200 || response.body().length>262144) throw unavailable();
            JsonNode obj = json.reader().with(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
                    .with(DeserializationFeature.FAIL_ON_READING_DUP_TREE_KEY).readTree(response.body());
            String id = obj.path("id").asText();
            String status = obj.path("status").asText();
            String payment = obj.path("payment_status").asText();
            if (!testId(id) || !obj.path("livemode").isBoolean() || obj.path("livemode").booleanValue()
                    || !"checkout.session".equals(obj.path("object").asText())
                    || !"payment".equals(obj.path("mode").asText()) || !"usd".equals(obj.path("currency").asText())
                    || !obj.path("amount_total").isIntegralNumber() || !obj.path("amount_total").canConvertToInt()
                    || obj.path("amount_total").intValue() <= 0) throw unavailable();
            String state = switch (status + "/" + payment) {
                case "open/unpaid", "complete/unpaid" -> "pending";
                case "complete/paid" -> "paid";
                case "expired/unpaid" -> "expired";
                default -> throw unavailable();
            };
            String url = obj.path("url").asText(null);
            if ("open".equals(status)) {
                if (url == null) throw unavailable();
                URI link = URI.create(url);
                if (!"https".equals(link.getScheme()) || !"checkout.stripe.com".equals(link.getRawAuthority())
                        || !("/c/pay/" + id).equals(link.getRawPath()) || link.getRawQuery()!=null)
                    throw unavailable();
            } else if (url != null) throw unavailable();
            return new Session(id,UUID.fromString(obj.path("client_reference_id").asText()),
                    obj.path("amount_total").intValue(),"usd",state,url,
                    UUID.fromString(obj.path("metadata").path("obhl_reservation").asText()));
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw unavailable();
        } catch (IOException | IllegalArgumentException e) {
            // Never echo response bodies, bearer links, provider errors or secrets.
            throw unavailable();
        }
    }

    private static ResponseStatusException unavailable() {
        return new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                "Stripe test checkout could not be verified. Reload and resume the same attempt.");
    }
}
