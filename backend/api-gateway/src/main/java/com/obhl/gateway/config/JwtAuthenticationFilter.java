package com.obhl.gateway.config;

import java.io.*;
import java.util.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import com.obhl.gateway.util.JwtUtil;
import com.obhl.gateway.service.MembershipService;
import com.obhl.gateway.service.LeagueScopeResolver;
import jakarta.servlet.*;
import jakarta.servlet.http.*;

@Component
public class JwtAuthenticationFilter extends OncePerRequestFilter {
 @Autowired private JwtUtil jwtUtil;
 @Autowired private MembershipService memberships;
 @Autowired private LeagueScopeResolver scopes;
 @Override protected void doFilterInternal(HttpServletRequest request,HttpServletResponse response,FilterChain chain) throws ServletException,IOException {
  String header=request.getHeader("Authorization");
  if(header!=null && header.startsWith("Bearer ") && jwtUtil.validateToken(header.substring(7))) {
   String username=jwtUtil.extractUsername(header.substring(7));
   if(username!=null && memberships.isActive(username)) {
    try {
     com.fasterxml.jackson.databind.JsonNode json=null;
     if(request.getContentType()!=null && request.getContentType().startsWith("application/json") && !Set.of("GET","HEAD","OPTIONS").contains(request.getMethod())) {
      byte[] body=request.getInputStream().readNBytes(2_000_001);
      if(body.length>2_000_000) { response.sendError(413); return; }
      request=new ReplayRequest(request,body);
      if(body.length>0) json=new ObjectMapper().readTree(body);
     }
     Long scope=scopes.resolve(request,json);
     request.setAttribute("leagueSeasonId",scope);
     List<String> roles=memberships.roles(username,scope);
     var auth=new UsernamePasswordAuthenticationToken(username,null,roles.stream().map(r->new SimpleGrantedAuthority("ROLE_"+r)).toList());
     SecurityContextHolder.getContext().setAuthentication(auth);
    } catch(IllegalArgumentException ex) {
     response.setStatus(400); response.setContentType("application/json");
     response.getWriter().write("{\"error\":\"Invalid or conflicting league session\"}"); return;
    }
   }
  }
  chain.doFilter(request,response);
 }
 private static class ReplayRequest extends HttpServletRequestWrapper {
  private final byte[] body;
  ReplayRequest(HttpServletRequest request,byte[] body) { super(request); this.body=body; }
  @Override public ServletInputStream getInputStream() {
   var stream=new ByteArrayInputStream(body);
   return new ServletInputStream() {
    public int read() { return stream.read(); }
    public boolean isFinished() { return stream.available()==0; }
    public boolean isReady() { return true; }
    public void setReadListener(ReadListener listener) { throw new UnsupportedOperationException(); }
   };
  }
  @Override public BufferedReader getReader() { return new BufferedReader(new InputStreamReader(getInputStream(),java.nio.charset.StandardCharsets.UTF_8)); }
 }
}
