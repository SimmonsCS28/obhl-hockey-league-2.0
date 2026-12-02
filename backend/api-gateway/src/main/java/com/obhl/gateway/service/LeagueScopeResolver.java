package com.obhl.gateway.service;

import java.util.*;
import java.util.regex.*;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/** Resource IDs take precedence over a browser hint. Conflicting explicit scopes fail closed. */
@Service
public class LeagueScopeResolver {
    private final JdbcTemplate jdbc;
    public LeagueScopeResolver(JdbcTemplate jdbc) { this.jdbc=jdbc; }
    public Long resolve(HttpServletRequest request,JsonNode body) {
        Set<Long> scopes=new HashSet<>();
        add(scopes,request.getParameter("seasonId"));
        String path=request.getRequestURI();
        resource(scopes,path,"/(?:games)/(\\d+)","SELECT season_id FROM games WHERE id=?");
        resource(scopes,path,"/(?:players)/(\\d+)","SELECT season_id FROM players WHERE id=?");
        resource(scopes,path,"/(?:teams|team)/(\\d+)","SELECT season_id FROM teams WHERE id=?");
        resource(scopes,path,"/coordinator/assignments/(\\d+)","SELECT g.season_id FROM shift_assignments a JOIN games g ON g.id=a.game_id WHERE a.id=?");
        resource(scopes,path,"/seasons/(\\d+)","SELECT id FROM seasons WHERE id=?");
        for(String key:List.of("gameId","teamId","playerId")) {
            String value=request.getParameter(key);
            if(value!=null) lookup(scopes,key,Long.parseLong(value));
        }
        if(body!=null) scan(scopes,body);
        if(scopes.size()>1) throw new IllegalArgumentException("Request combines different league sessions");
        if(!scopes.isEmpty()) return scopes.iterator().next();
        String hint=request.getHeader("X-League-Season-Id");
        return hint==null || hint.isBlank()?null:Long.valueOf(hint);
    }
    private void scan(Set<Long> scopes,JsonNode node) {
        if(node.isArray()) { node.forEach(n->scan(scopes,n)); return; }
        if(!node.isObject()) return;
        node.fields().forEachRemaining(f->{
            if(f.getKey().equals("seasonId") && !f.getValue().isNull()) add(scopes,f.getValue().asText());
            else if(Set.of("gameId","teamId","homeTeamId","awayTeamId","playerId").contains(f.getKey()) && f.getValue().canConvertToLong()) lookup(scopes,f.getKey(),f.getValue().longValue());
            else if(f.getValue().isContainerNode()) scan(scopes,f.getValue());
        });
    }
    private void lookup(Set<Long> scopes,String key,long id) {
        String table=key.equals("gameId")?"games":key.equals("playerId")?"players":"teams";
        scopes.addAll(jdbc.queryForList("SELECT season_id FROM "+table+" WHERE id=?",Long.class,id));
        scopes.remove(null);
    }
    private void resource(Set<Long> scopes,String path,String regex,String sql) {
        Matcher match=Pattern.compile(regex+"(?:/|$)").matcher(path);
        if(match.find()) scopes.addAll(jdbc.queryForList(sql,Long.class,Long.valueOf(match.group(1))));
        scopes.remove(null);
    }
    private void add(Set<Long> scopes,String id) { if(id!=null && !id.isBlank()) scopes.add(Long.valueOf(id)); }
}
