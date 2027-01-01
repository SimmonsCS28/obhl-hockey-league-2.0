package com.obhl.gateway.service;

import com.obhl.gateway.service.Mail.Outcome;

import org.apache.hc.client5.http.ConnectTimeoutException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.AwsCredentialsProvider;
import software.amazon.awssdk.auth.credentials.InstanceProfileCredentialsProvider;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.awscore.exception.AwsServiceException;
import software.amazon.awssdk.core.SdkBytes;
import software.amazon.awssdk.core.exception.SdkException;
import software.amazon.awssdk.core.exception.SdkServiceException;
import software.amazon.awssdk.http.apache5.Apache5HttpClient;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.retries.DefaultRetryStrategy;
import software.amazon.awssdk.services.sesv2.SesV2Client;
import software.amazon.awssdk.services.sesv2.SesV2ClientBuilder;
import software.amazon.awssdk.services.sesv2.model.Attachment;
import software.amazon.awssdk.services.sesv2.model.Content;
import software.amazon.awssdk.services.sesv2.model.MessageHeader;
import software.amazon.awssdk.services.sesv2.model.SendEmailRequest;

import java.net.ConnectException;
import java.net.NoRouteToHostException;
import java.net.URI;
import java.net.UnknownHostException;
import java.time.Duration;

/**
 * Sends through Amazon SES, signed in as the AWS server this runs on. A copy of the site anywhere
 * else has no such sign-in, so it cannot send real mail this way whatever its settings say.
 */
@Component
class SesMail {
    private static final Logger log = LoggerFactory.getLogger(SesMail.class);

    private final AwsCredentialsProvider signIn;
    private final SesV2Client ses;

    /** standIn is the address of a made-up SES on this computer, for tests. It gets a made-up sign-in. */
    SesMail(@Value("${ses.stand-in:}") String standIn) {
        boolean real = standIn.isBlank();
        signIn =
                real
                        ? InstanceProfileCredentialsProvider.create()
                        : StaticCredentialsProvider.create(AwsBasicCredentials.create("made-up", "made-up"));
        SesV2ClientBuilder client =
                SesV2Client.builder()
                        .region(Region.US_EAST_1)
                        .credentialsProvider(signIn)
                        .httpClientBuilder(
                                Apache5HttpClient.builder()
                                        .connectionTimeout(Duration.ofSeconds(5))
                                        .socketTimeout(Duration.ofSeconds(15)))
                        // Only when SES says it is going too fast. After any other failure the email may
                        // have gone out, and a second try would send it twice.
                        .overrideConfiguration(
                                each ->
                                        each.retryStrategy(
                                                DefaultRetryStrategy.standardStrategyBuilder()
                                                        // Without this the library adds its own reasons to try again.
                                                        .useClientDefaults(false)
                                                        .retryOnException(SesMail::tooFast)
                                                        .build()));
        if (!real) client.endpointOverride(URI.create(standIn));
        ses = client.build();
    }

    /** about says which email this is in the log. */
    Outcome send(String about, Mail mail) {
        try {
            signIn.resolveCredentials();
        } catch (SdkException e) {
            log.error("Failed to send email {}: this is not the AWS server, or its role is missing", about);
            return Outcome.NOT_SENT;
        }
        try {
            ses.sendEmail(request(mail));
            return Outcome.SENT;
        } catch (AwsServiceException e) {
            log.error("Failed to send email {}: SES answered {} {}", about, e.statusCode(), e.awsErrorDetails().errorCode());
            return Outcome.NOT_SENT;
        } catch (SdkException e) {
            Outcome outcome = neverArrived(e) ? Outcome.NOT_SENT : Outcome.UNSURE;
            log.error("Email {} is {}: {}", about, outcome, e.getMessage());
            return outcome;
        }
    }

    private static SendEmailRequest request(Mail mail) {
        return SendEmailRequest.builder()
                .fromEmailAddress(mail.from())
                .destination(to -> to.toAddresses(mail.to()))
                .replyToAddresses(mail.hasReplyTo() ? new String[] {mail.replyTo()} : new String[0])
                .content(
                        content ->
                                content.simple(
                                        message ->
                                                message.subject(utf8(mail.subject()))
                                                        .body(body -> body.html(utf8(mail.html())).text(utf8(mail.text())))
                                                        .headers(
                                                                mail.headers().entrySet().stream()
                                                                        .map(
                                                                                each ->
                                                                                        MessageHeader.builder()
                                                                                                .name(each.getKey())
                                                                                                .value(each.getValue())
                                                                                                .build())
                                                                        .toList())
                                                        .attachments(
                                                                mail.attachments().stream()
                                                                        .map(
                                                                                each ->
                                                                                        Attachment.builder()
                                                                                                .fileName(each.filename())
                                                                                                .rawContent(SdkBytes.fromByteArray(each.content()))
                                                                                                .build())
                                                                        .toList())))
                .build();
    }

    private static Content utf8(String text) {
        return Content.builder().data(text).charset("UTF-8").build();
    }

    private static boolean tooFast(Throwable e) {
        return e instanceof SdkServiceException answer && answer.isThrottlingException();
    }

    private static boolean neverArrived(Throwable e) {
        for (Throwable each = e; each != null; each = each.getCause())
            if (each instanceof ConnectException
                    || each instanceof ConnectTimeoutException
                    || each instanceof NoRouteToHostException
                    || each instanceof UnknownHostException) return true;
        return false;
    }
}
