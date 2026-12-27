package com.obhl.gateway.config;

import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;

/** Lets AttendanceEmailService run by itself. It is the only job on a timer in this service. */
@Configuration
@EnableScheduling
public class SchedulingConfig {}
