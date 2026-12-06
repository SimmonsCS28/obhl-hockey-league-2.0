package com.obhl.league.service;
import org.junit.jupiter.api.Test;
import com.obhl.league.model.Season;
import java.time.LocalDate;
import static org.junit.jupiter.api.Assertions.*;
class DraftLeagueLifecycleTest {
 private Season season(long id,long league,String start,String end) { var s=new Season();s.setId(id);s.setLeagueDefinitionId(league);s.setStartDate(LocalDate.parse(start));s.setEndDate(LocalDate.parse(end));return s; }
 @Test void laterCDraftRetiresEarlierCIncludingOverlapButPreservesD() {
  var selected=season(3,2,"2026-11-01","2027-03-31");
  assertTrue(DraftService.retires(season(1,2,"2026-06-01","2026-08-31"),selected));
  assertFalse(DraftService.retires(season(2,3,"2026-06-01","2026-08-31"),selected));
  assertTrue(DraftService.retires(season(4,2,"2026-09-01","2027-04-01"),selected));
  assertFalse(DraftService.retires(selected,selected));
 }
}
