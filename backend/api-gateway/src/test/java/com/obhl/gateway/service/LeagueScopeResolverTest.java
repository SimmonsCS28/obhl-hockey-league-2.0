package com.obhl.gateway.service;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletRequest;
import com.fasterxml.jackson.databind.ObjectMapper;
class LeagueScopeResolverTest {
 private final JdbcTemplate jdbc=mock(JdbcTemplate.class);
 private final LeagueScopeResolver resolver=new LeagueScopeResolver(jdbc);
 @Test void actualGameOverridesForgedBrowserHint() throws Exception {
  var req=new MockHttpServletRequest("POST","/api/v1/games/50/finalize"); req.addHeader("X-League-Season-Id","1");
  when(jdbc.queryForList("SELECT season_id FROM games WHERE id=?",Long.class,50L)).thenReturn(List.of(2L));
  assertEquals(2L,resolver.resolve(req,null));
 }
 @Test void conflictingBodyCannotRetargetGame() throws Exception {
  var req=new MockHttpServletRequest("POST","/api/v1/games/50/finalize");
  when(jdbc.queryForList("SELECT season_id FROM games WHERE id=?",Long.class,50L)).thenReturn(List.of(2L));
  assertThrows(IllegalArgumentException.class,()->resolver.resolve(req,new ObjectMapper().readTree("{\"seasonId\":1}")));
 }
 @Test void coordinatorProposalUsesGameNotHeader() throws Exception {
  var req=new MockHttpServletRequest("POST","/api/v1/coordinator/propose"); req.addHeader("X-League-Season-Id","1");
  when(jdbc.queryForList("SELECT season_id FROM games WHERE id=?",Long.class,50L)).thenReturn(List.of(2L));
  assertEquals(2L,resolver.resolve(req,new ObjectMapper().readTree("{\"gameId\":50,\"userId\":10}")));
 }
 @Test void unscopedRequestDoesNotInheritAnyLeague() { assertNull(resolver.resolve(new MockHttpServletRequest("GET","/api/v1/me/memberships"),null)); }
 @Test void explicitSeasonIsUsedForLists() { var req=new MockHttpServletRequest("GET","/api/v1/coordinator/assignments");req.setParameter("seasonId","3");assertEquals(3L,resolver.resolve(req,null)); }
 @Test void malformedHintFailsClosed() { var req=new MockHttpServletRequest();req.addHeader("X-League-Season-Id","abc");assertThrows(IllegalArgumentException.class,()->resolver.resolve(req,null)); }
}
