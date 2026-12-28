package com.obhl.league.dto;

import java.util.List;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.databind.JsonNode;

import lombok.Data;

@Data
public class DraftStateDTO {
    private String seasonName;
    private Long seasonId;
    private int teamCount;
    private List<DraftPlayerDTO> playerPool;
    private List<DraftTeamDTO> teams;

    @JsonProperty("isLive")
    private boolean isLive;

    /** The setup wizard's own answers, kept as it sent them. Gone once the board exists. */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    private JsonNode setup;

    /** The last auto-draft's recap, its check marks and who sat where before it, as the board sent it. */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    private JsonNode autoDraft;
}
