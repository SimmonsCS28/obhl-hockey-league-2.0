package com.obhl.league.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;

import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.obhl.league.dto.DraftStateDTO;
import com.obhl.league.model.DraftSave;

/** The auto-draft's recap names people and holds their emails, so it is saved but never shared. */
class DraftRecapStorageTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final String RECAP = """
            {"mix":2,"before":{"1":["gm@example.test"]},
             "concerns":[{"id":"one:a@example.test|b@example.test","section":"requests","title":"Ann Able asked for Bo Baker"}],
             "marks":{"one:a@example.test|b@example.test":"ignored"}}""";
    private static final String BOARD = """
            {"seasonName":"Test","teamCount":1,"isLive":true,"playerPool":[],
             "teams":[{"id":1,"name":"Team 1","players":[]}],"autoDraft":%s}""".formatted(RECAP);

    @Test
    void theRecapAndItsCheckMarksSurviveASave() throws Exception {
        DraftStateDTO received = MAPPER.readValue(BOARD, DraftStateDTO.class);
        String stored = MAPPER.writeValueAsString(received);
        assertEquals(MAPPER.readTree(RECAP), MAPPER.readTree(stored).get("autoDraft"));
    }

    @Test
    void aBoardThatWasNeverAutoDraftedStoresNoRecap() throws Exception {
        assertFalse(MAPPER.readTree(MAPPER.writeValueAsString(new DraftStateDTO())).has("autoDraft"));
    }

    @Test
    void theWatchLinkNeverCarriesTheRecap() throws Exception {
        DraftSave draft = new DraftSave();
        draft.setId(1L);
        draft.setDraftData(BOARD);
        String shared = new DraftShareService(null).projectForViewing(draft);
        assertFalse(MAPPER.readTree(shared).has("autoDraft"));
        assertFalse(shared.contains("example.test"));
        assertFalse(shared.contains("Bo Baker"));
    }
}
