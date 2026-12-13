package com.obhl.demo.substitutes;

import com.obhl.attendance.Attendance.Member;
import com.obhl.attendance.Attendance.Rsvp;

import com.obhl.attendance.Attendance.Member;
import com.obhl.attendance.Attendance.Rsvp;
import com.obhl.gateway.substitutes.PlayerCoverage;
import com.obhl.gateway.substitutes.PlayerCoverage.*;
import com.obhl.gateway.substitutes.SubstituteWorkflow.Game;
import com.obhl.gateway.substitutes.SubstituteWorkflow.Kind;
import static com.obhl.demo.substitutes.CoordinatorStore.*;
import static com.obhl.demo.substitutes.Fixtures.*;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;
import java.util.stream.Collectors;

final class SkaterDesk {
    static final List<String> SIDES = List.of("home","away");
    static final Target TARGET = new Target(TARGET_RATING,"Defense");

    record Outcome(String side, long candidate, long by, UUID receipt, Instant at, String reason) { }
    record Log(String side, String text, Instant at) { }
    record Data(Map<String,State> teams, Map<Long,Instant> touched, List<Log> log, Outcome outcome) { }
    record Prepared(UUID token, String side, long gm, long candidate, Instant expires) { }
    record Change(Data data, List<Mail> mail, Map<String,Object> preview) { }

    // One short-lived challenge per GM. A restart requires a new preview.
    private final Map<Long,Prepared> preparations = new HashMap<>();

    static String name(String side) { return side.equals("home") ? "Herons" : "Otters"; }
    static String other(String side) { return side.equals("home") ? "away" : "home"; }
    static Person owner(String side) { return side.equals("home") ? HOME : AWAY; }
    private static List<Person> roster(String side) { return side.equals("home") ? HOME_ROSTER : AWAY_ROSTER; }

    static Data seed(Instant start) {
        Map<String,State> teams = new LinkedHashMap<>();
        var touched = new HashMap<Long,Instant>();
        for (String side : SIDES) {
            boolean home = side.equals("home");
            var game = new Game(GAME_ID, TEAM_ID+(home?0:1), HOME.account(), AWAY.account(),
                    COORD.account(), start, start.minusSeconds(1));
            // The sample starts with real fixture replies. Unanswered members have no row.
            State team = PlayerCoverage.create(game,home,roster(side).stream().map(p -> new Member(p.account(),false)).toList());
            Instant replied = start.minus(Duration.ofDays(2));
            for (Person p : roster(side).subList(0,home?6:5)) {
                team = PlayerCoverage.rsvp(team,p.account(),Rsvp.GOING,replied);
                touched.put(p.account(),replied);
            }
            teams.put(side,team);
        }
        return new Data(teams,touched,List.of(),null);
    }

    private static String ownSide(Person person) {
        if (person.equals(HOME) || HOME_ROSTER.contains(person)) return "home";
        if (person.equals(AWAY) || AWAY_ROSTER.contains(person)) return "away";
        return null;
    }

    private static List<Candidate> candidates(Data data, String side) {
        var rival = data.teams.get(other(side));
        return POOL.stream().filter(p -> p.kind()==Kind.PLAYER)
                .map(p -> new Candidate(p.person().account(),p.rating(),p.position(),p.league(),eligible(p,Kind.PLAYER),
                        p.conflict() || rival.selections().containsKey(p.person().account()))).toList();
    }

    private static boolean eligibleNow(Data data, String side, long account) {
        return candidates(data,side).stream().anyMatch(p -> p.accountId()==account && p.eligible() && !p.conflict()
                && p.rating()!=null && p.rating()==TARGET_RATING && TARGET.position().equalsIgnoreCase(p.position()));
    }

    private static Person named(Command cmd) {
        if (cmd.candidateIds()==null || cmd.candidateIds().size()!=1) throw new IllegalArgumentException("Choose exactly one named volunteer");
        return lookup(cmd.candidateIds().get(0)).orElseThrow(() -> new IllegalArgumentException("Unknown volunteer"));
    }

    private static void require(boolean condition, String message) {
        if (!condition) throw new IllegalStateException(message);
    }

    private static void authorized(boolean condition, String message) {
        if (!condition) throw new SecurityException(message);
    }

    static String teamFor(Person person, Command cmd, Data data) {
        if ("attendance".equals(cmd.action())) {
            String side=ownSide(person);
            authorized(side!=null && roster(side).contains(person),"Only a rostered skater may set their attendance");
            authorized(cmd.team()==null || cmd.team().equals(side),"That player belongs to the other roster");
            return side;
        }
        if (cmd.team()!=null && SIDES.contains(cmd.team())) return cmd.team();
        if (cmd.team()==null && person.gm()) return ownSide(person);
        if (cmd.team()==null && cmd.offerId()!=null) {
            for (String side : SIDES) {
                var invitation = data.teams.get(side).invitations().get(person.account());
                if (invitation!=null && invitation.id().equals(cmd.offerId())) return side;
            }
        }
        throw new IllegalArgumentException("Select the home or away team");
    }

    Change apply(Data data, List<Mail> existing, Person person, Command cmd, Instant now) {
        String side = teamFor(person,cmd,data);
        State before = data.teams.get(side);
        State next = before;
        Outcome outcome = data.outcome;
        var touched = new HashMap<>(data.touched);
        var mail = new ArrayList<>(existing);
        var log = new ArrayList<>(data.log);
        String event = null;

        if (outcome!=null && "field-forfeit".equals(cmd.action()) && person.account()==outcome.by
                && outcome.side.equals(side) && named(cmd).account()==outcome.candidate
                && outcome.receipt.equals(cmd.confirmation())) return new Change(data,existing,null);
        require(now.isBefore(before.game().cutoff()),"This game's cutoff has passed");
        if (outcome!=null && !"attendance".equals(cmd.action())) throw new IllegalStateException("This game already has a recorded forfeit election");

        switch (cmd.action()) {
            case "attendance" -> {
                Rsvp response;
                response = switch (Objects.requireNonNullElse(cmd.response(),"").toLowerCase(Locale.ROOT)) {
                    case "going" -> Rsvp.GOING;
                    case "out" -> Rsvp.OUT;
                    default -> throw new IllegalArgumentException("Choose Going or Out");
                };
                next = PlayerCoverage.rsvp(before,person.account(),response,now);
                if (!before.equals(next)) touched.put(person.account(),now);
            }
            case "open" -> {
                authorized(person.equals(owner(side)),"Only the requesting team's GM opens this invitation");
                next=PlayerCoverage.invite(before,person.account(),TARGET,candidates(data,side),now);
                String when=before.game().startsAt().atZone(LOCAL).format(java.time.format.DateTimeFormatter.ofPattern("EEE, MMM d 'at' h:mm a z",Locale.US));
                for (var item:next.invitations().entrySet()) {
                    var to=byAccount(item.getKey());
                    UUID id=item.getValue().id();
                    if (mail.stream().noneMatch(m->m.id().equals(id))) {
                        String subject="Interested in playing defense for the " + name(side) + "?";
                        String body="Hi " + to.name() + ",\n\nThe " + name(side) + " are gathering interest for their game against the "
                                + name(other(side)) + " on " + when + " at the East rink, Sun Prairie Ice Arena. Reply Interested or Pass. "
                                + "This is a request for availability. Your spot is confirmed only after both game GMs approve you while the team is short.";
                        mail.add(new Mail(id,"interest",Kind.PLAYER,to.account(),subject,body,now,side));
                    }
                }
                event=person.name()+" requested substitute interest";
            }
            case "interested","pass" -> {
                var invited=before.invitations().get(person.account());
                authorized(invited!=null && invited.id().equals(cmd.offerId()),"This is not your invitation");
                Response response=cmd.action().equals("pass") ? Response.PASS : Response.INTERESTED;
                next=PlayerCoverage.respond(before,person.account(),cmd.offerId(),response,candidates(data,side),now);
                if (response==Response.INTERESTED && before.responses().get(person.account())!=response) {
                    for (var gm : List.of(HOME,AWAY)) notice(mail,side,"approval",gm,person.account(),
                            person.name()+" volunteered for the "+name(side),
                            "Review this player's interest. Both game GMs vote on this named player.",now);
                }
                event=person.name() + (response==Response.INTERESTED?" expressed interest":" passed on the invitation");
            }
            case "approve","deny" -> {
                authorized(person.gm(),"Only the two GMs playing this game may decide");
                Person volunteer=named(cmd);
                var decision=cmd.action().equals("approve") ? Decision.APPROVED : Decision.DENIED;
                if (decision==Decision.APPROVED && !before.selections().containsKey(volunteer.account()))
                    require(PlayerCoverage.going(before)<PlayerCoverage.REQUIRED_SKATERS,"This team already has seven skaters");
                next=PlayerCoverage.decide(before,person.account(),volunteer.account(),decision,candidates(data,side),now);
                event=person.name() + (decision==Decision.APPROVED?" approved ":" denied ") + volunteer.name();
                if (next.selections().containsKey(volunteer.account()) && !before.selections().containsKey(volunteer.account()))
                    for (Person to:List.of(HOME,AWAY,COORD,volunteer))
                        notice(mail,side,"filled",to,volunteer.account(),"Confirmed substitute for the "+name(side),
                                volunteer.name()+" has both GM approvals and is on this game's lineup.",now);
            }
            case "forfeit-preview","field-forfeit" -> {
                authorized(person.equals(owner(side)),"Only this short team's GM can elect to forfeit");
                Person volunteer=named(cmd);
                // Perform the same domain eligibility check during preview and immediately before commit.
                State alternative=PlayerCoverage.fieldAtForfeit(before,person.account(),volunteer.account(),
                        true,candidates(data,side),now);
                if (cmd.action().equals("forfeit-preview")) {
                    var prepared=new Prepared(UUID.randomUUID(),side,person.account(),volunteer.account(),now.plusSeconds(90));
                    preparations.put(person.account(),prepared);
                    return new Change(data,existing,Map.of("token",prepared.token,"candidateId",volunteer.id(),
                            "team",side,"loser",name(side),"winner",name(other(side)),
                            "message","Field "+volunteer.name()+" for the "+name(side)+" and record a forfeit. The projected result is a 1–0 win for the "+name(other(side))+"."));
                }
                var proof=preparations.get(person.account());
                require(proof!=null && proof.token.equals(cmd.confirmation()) && proof.side.equals(side)
                        && proof.candidate==volunteer.account() && now.isBefore(proof.expires),"Review and confirm this specific forfeit again");
                next=alternative;
                String reason="Owning GM elected to field an interested player without joint game-GM approval";
                outcome=new Outcome(side,volunteer.account(),person.account(),proof.token,now,reason);
                event=person.name()+" confirmed a team forfeit to field "+volunteer.name();
                for (Person to:List.of(HOME,AWAY,COORD,volunteer)) notice(mail,side,"forfeit",to,volunteer.account(),
                        "Forfeit elected by the "+name(side),event+". Projected result: "+name(other(side))+" win 1–0.",now);
            }
            default -> throw new IllegalArgumentException("Unknown skater action");
        }
        if (!next.equals(before) && event!=null) log.add(new Log(side,event,now));
        var teams=new LinkedHashMap<>(data.teams);
        teams.put(side,next);
        return new Change(new Data(teams,touched,log,outcome),mail,null);
    }

    private static void notice(List<Mail> mail,String side,String type,Person to,long player,String subject,String body,Instant now) {
        UUID id=UUID.nameUUIDFromBytes((GAME_ID+"/"+side+"/"+type+"/"+to.account()+"/"+player).getBytes(StandardCharsets.UTF_8));
        if (mail.stream().noneMatch(m->m.id().equals(id))) mail.add(new Mail(id,type,Kind.PLAYER,to.account(),subject,body,now,side));
    }

    static Object outcome(Data data) {
        Outcome o=data.outcome;
        if (o==null) return null;
        boolean home=o.side.equals("home");
        return Map.of("team",o.side,"loser",name(o.side),"winner",name(other(o.side)),"score","1–0",
                "homeScore",home?0:1,"awayScore",home?1:0,"reason",o.reason,"by",byAccount(o.by).name(),
                "candidateId",byAccount(o.candidate).id(),"at",o.at);
    }

    static List<Map<String,Object>> substitutes(Data data) {
        List<Map<String,Object>> result=new ArrayList<>();
        for (String side:SIDES) for (var row:data.teams.get(side).selections().entrySet()) {
            String status=row.getValue()==Selection.FIELDED_AT_FORFEIT?"forfeitAppearance":"confirmed";
            result.add(Map.of("gameId",GAME_ID,"team",name(side),"position","Defense","name",byAccount(row.getKey()).name(),"status",status));
        }
        return result;
    }

    private static String rsvp(State state,long account) {
        var r=state.attendance().get(account);
        return r==null?"no-reply":r.name().toLowerCase(Locale.ROOT);
    }
    static Map<String,Object> attendance(Data data,Person who) {
        List<Map<String,Object>> teams=new ArrayList<>();
        for (String side:SIDES) {
            var team=data.teams.get(side);
            var entries=roster(side);
            var row=new LinkedHashMap<String,Object>();
            row.put("id",side);
            row.put("name",name(side));
            for (String response:List.of("going","out","no-reply")) {
                row.put(response.equals("no-reply")?"noReply":response,
                        entries.stream().filter(p->rsvp(team,p.account()).equals(response)).count());
            }
            row.put("subCount",team.selections().size());
            row.put("skatingCount",PlayerCoverage.going(team));
            row.put("roster",!who.equals(owner(side))? List.of() : entries.stream().map(p->{
                var item=new LinkedHashMap<String,Object>();
                item.put("id",p.id());item.put("name",p.name());item.put("response",rsvp(team,p.account()));
                item.put("updatedAt",data.touched.get(p.account()));
                return item;
            }).toList());
            teams.add(row);
        }
        var view=new LinkedHashMap<String,Object>();
        String mySide=ownSide(who);
        boolean skater=mySide!=null && roster(mySide).contains(who);
        view.put("teams",teams);
        view.put("meTeam",skater?mySide:null);
        view.put("myResponse",skater?rsvp(data.teams.get(mySide),who.account()):null);
        return view;
    }

    private static String decision(Decision decision) { return decision==null?"pending":decision.name().toLowerCase(Locale.ROOT); }
    private static String interest(State s, long candidate) {
        if(s.selections().get(candidate)==Selection.FIELDED_AT_FORFEIT) return "forfeitAppearance";
        if(s.selections().containsKey(candidate)) return "filled";
        var response=s.responses().get(candidate);
        if(response==Response.INTERESTED) return "interested";
        if(response==Response.PASS) return "passed";
        return s.invitations().containsKey(candidate)?"invited":"eligible";
    }

    static Map<String,Object> workflow(Data data, String side, Person actor, Instant now) {
        var state=data.teams.get(side);
        boolean staff=actor.coordinator()||actor.gm();
        boolean active=data.outcome==null && now.isBefore(state.game().cutoff());
        List<Map<String,Object>> candidates=new ArrayList<>();
        if(staff) for(var p:POOL) {
            if(p.kind()!=Kind.PLAYER || !eligible(p,Kind.PLAYER) || !Objects.equals(p.rating(),TARGET_RATING)) continue;
            long id=p.person().account();
            String which=interest(state,id);
            candidates.add(Map.of("id",p.person().id(),"name",p.person().name(),"rating",p.rating(),"league",p.league(),
                    "interest",which,"homeDecision",decision(state.homeDecisions().get(id)),"awayDecision",decision(state.awayDecisions().get(id)),
                    "homeApproved",state.homeDecisions().get(id)==Decision.APPROVED,"awayApproved",state.awayDecisions().get(id)==Decision.APPROVED,
                    "eligible",eligibleNow(data,side,id)));
        }
        var actions=new ArrayList<String>();
        var invited=state.invitations().get(actor.account());
        if(active) {
            if(actor.equals(owner(side)) && state.invitations().isEmpty()) actions.add("open");
            if(actor.gm() && state.responses().containsValue(Response.INTERESTED)) {
                actions.add("deny");
                if(PlayerCoverage.going(state)<PlayerCoverage.REQUIRED_SKATERS) {
                    actions.add("approve");
                    if(actor.equals(owner(side))) { actions.add("forfeit-preview");actions.add("field-forfeit"); }
                }
            }
            if(invited!=null && eligibleNow(data,side,actor.account()) && !state.selections().containsKey(actor.account()))
                actions.addAll(List.of("interested","pass"));
        }
        var view=new LinkedHashMap<String,Object>();
        view.put("kind","player");
        view.put("team",side);
        view.put("position","Defense");
        view.put("requestingTeam",name(side));
        view.put("status",!active?"closed":state.invitations().isEmpty()?"idle":
                PlayerCoverage.going(state)>=PlayerCoverage.REQUIRED_SKATERS && !state.selections().isEmpty()?"filled":"waiting");
        view.put("targetRating",staff?TARGET_RATING:null);
        view.put("skatingCount",PlayerCoverage.going(state));
        view.put("candidates",candidates);
        view.put("actions",actions);
        view.put("approvedBy",List.of());
        view.put("history",staff?data.log.stream().filter(e->e.side.equals(side)).map(Log::text).toList():List.of());
        view.put("offeredTo",null);
        view.put("expiresAt",null);
        view.put("filledBy",null);
        return view;
    }

    static String defaultSide(Data data, Person actor) {
        String own=ownSide(actor);
        if(own!=null) return own;
        for(String side:SIDES) if(data.teams.get(side).invitations().containsKey(actor.account())) return side;
        for(String side:SIDES) if(!data.teams.get(side).invitations().isEmpty()) return side;
        return "home";
    }

    static String messageStatus(Data data, Mail m, Instant now) {
        if(!m.type().equals("interest")) return "notice";
        var state=data.teams.get(m.team());
        var interest=interest(state,m.recipient());
        if(interest.equals("invited")) return data.outcome==null && now.isBefore(state.game().cutoff())
                && eligibleNow(data,m.team(),m.recipient())?"active":"closed";
        return switch (interest) {
            case "interested", "passed" -> interest;
            case "filled", "forfeitAppearance" -> "accepted";
            default -> "closed";
        };
    }
}
