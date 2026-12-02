package com.obhl.gateway.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDate;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class AnnouncementCreateDTO {
    private Long leagueDefinitionId;
    private String title;
    private String content;
    private Integer authorId;
    private String authorName;
    private Boolean isActive;
    private LocalDate startDate;
    private LocalDate endDate;
}
