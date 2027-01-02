package com.obhl.stats.config;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.*;
import java.util.List;
import org.junit.jupiter.api.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.*;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.util.ReflectionTestUtils;
import com.obhl.stats.util.JwtUtil;

class LeagueFieldAccessTest {
 private final JwtUtil jwt=mock(JwtUtil.class);
 private final JdbcTemplate jdbc=mock(JdbcTemplate.class);
 private final JwtAuthenticationFilter filter=new JwtAuthenticationFilter();
 @BeforeEach void setup() {
  SecurityContextHolder.clearContext();
  ReflectionTestUtils.setField(filter,"jwtUtil",jwt);
  ReflectionTestUtils.setField(filter,"jdbc",jdbc);
  ReflectionTestUtils.setField(filter,"internalServiceKey","test-internal-key");
  when(jwt.validateToken("token")).thenReturn(true);
  when(jwt.extractUsername("token")).thenReturn("member");
 }
 @AfterEach void cleanup() { SecurityContextHolder.clearContext(); }
 private MockHttpServletRequest request(String path) { var r=new MockHttpServletRequest("GET",path);r.addHeader("Authorization","Bearer token");return r; }
 @Test void otherLeagueDoesNotGetPrivateFields() throws Exception {
  var req=request("/api/v1/players");req.setParameter("seasonId","1");
  when(jdbc.queryForList("SELECT role_code FROM obhl_roles_for(?,?)",String.class,"member",1L)).thenReturn(List.of("USER"));
  filter.doFilter(req,new MockHttpServletResponse(),(r,s)->assertFalse(PlayerAccess.isPrivileged(SecurityContextHolder.getContext().getAuthentication())));
  verify(jwt,never()).getRolesFromToken(anyString());
 }
 @Test void coordinatorCanReadTheirOwnLeagueFields() throws Exception {
  var req=request("/api/v1/players");req.setParameter("seasonId","2");
  when(jdbc.queryForList("SELECT role_code FROM obhl_roles_for(?,?)",String.class,"member",2L)).thenReturn(List.of("USER","GOALIE_COORDINATOR"));
  filter.doFilter(req,new MockHttpServletResponse(),(r,s)->assertTrue(PlayerAccess.isPrivileged(SecurityContextHolder.getContext().getAuthentication())));
 }
 @Test void hintCannotGrantPrivateAccessToAllLeagueListing() throws Exception {
  var req=request("/api/v1/players");req.addHeader("X-League-Season-Id","2");
  when(jdbc.queryForList("SELECT role_code FROM obhl_roles_for(?,?)",String.class,"member",null)).thenReturn(List.of("USER"));
  filter.doFilter(req,new MockHttpServletResponse(),(r,s)->assertFalse(PlayerAccess.isPrivileged(SecurityContextHolder.getContext().getAuthentication())));
 }
 @Test void foreignPlayerAndExplicitSeasonConflict() throws Exception {
  var req=request("/api/v1/players/5");req.setParameter("seasonId","1");
  when(jdbc.queryForList("SELECT season_id FROM players WHERE id=?",Long.class,5L)).thenReturn(List.of(2L));
  var response=new MockHttpServletResponse();
  filter.doFilter(req,response,(r,s)->fail("conflicting request reached controller"));
  assertEquals(400,response.getStatus());
 }
 private MockHttpServletRequest rating(List<String> roles) {
  // A goalie is on no team, so team_id comes back empty.
  when(jdbc.queryForList("SELECT team_id FROM players WHERE id=?",Long.class,7L)).thenReturn(java.util.Collections.singletonList(null));
  when(jdbc.queryForList("SELECT season_id FROM players WHERE id=?",Long.class,7L)).thenReturn(List.of(2L));
  when(jdbc.queryForList("SELECT role_code FROM obhl_roles_for(?,?)",String.class,"member",2L)).thenReturn(new java.util.ArrayList<>(roles));
  return request("/api/v1/gm/players/7/skill");
 }
 @Test void coordinatorCanRateAGoalieWhoIsOnNoTeamButNotASkater() throws Exception {
  var reached=new boolean[1];
  filter.doFilter(rating(List.of("USER","GOALIE_COORDINATOR")),new MockHttpServletResponse(),(r,s)->{
   var auth=SecurityContextHolder.getContext().getAuthentication();
   assertTrue(PlayerAccess.canRateSkill(auth,"G"));
   assertFalse(PlayerAccess.canRateSkill(auth,"D"));
   reached[0]=true;
  });
  assertTrue(reached[0]);
 }
 @Test void gmCannotRateAPlayerWhoIsOnNoTeam() throws Exception {
  var reached=new boolean[1];
  when(jdbc.queryForObject(anyString(),eq(Boolean.class),eq("member"),isNull())).thenReturn(false);
  filter.doFilter(rating(List.of("USER","GM")),new MockHttpServletResponse(),(r,s)->{
   assertFalse(PlayerAccess.canRateSkill(SecurityContextHolder.getContext().getAuthentication(),"G"));
   reached[0]=true;
  });
  assertTrue(reached[0]);
 }
}
