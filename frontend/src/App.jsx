import { createBrowserRouter, Navigate, RouterProvider } from 'react-router-dom';
import './App.css';
import AdminDashboard from './components/AdminDashboard';
import AdminLayout from './components/AdminLayout';
import GMLayout from './components/GMLayout';
import LiveScoreEntry from './components/LiveScoreEntry';
import ProtectedRoute from './components/ProtectedRoute';
import DraftWatch from './components/admin/draft/DraftWatch';
import SkateSheet from './components/admin/draft/SkateSheet';
import PublicLayout from './components/PublicLayout';
import TournamentLayout from './components/tournament/TournamentLayout';
import TournamentHome from './components/tournament/TournamentHome';
import TournamentTeams from './components/tournament/TournamentTeams';
import TournamentTeamRoster from './components/tournament/TournamentTeamRoster';
import TournamentPlayers from './components/tournament/TournamentPlayers';
import TournamentSchedule from './components/tournament/TournamentSchedule';
import TournamentBracket from './components/tournament/TournamentBracket';
import TournamentRules from './components/tournament/TournamentRules';
import TournamentArchive from './components/tournament/TournamentArchive';
import ScheduleManager from './components/ScheduleManager';
import SchedulePage from './components/SchedulePage';
import TeamDetails from './components/TeamDetails';
import GMDashboard from './components/gm/GMDashboard';
import GMSchedule from './components/gm/GMSchedule';
import GMTeam from './components/gm/GMTeam';
import GamePreview from './components/public/GamePreview';
import GameRecap from './components/public/GameRecap';
import Home from './components/public/Home';
import PlayersPage from './components/public/PlayersPage';
import SeasonsPage from './components/public/SeasonsPage';
import StandingsPage from './components/public/StandingsPage';
import TeamRosterPage from './components/public/TeamRosterPage';
import TeamsPage from './components/public/TeamsPage';
import RulesPage from './components/public/RulesPage';
import PrivacyPage from './components/public/PrivacyPage';
import { AuthProvider } from './contexts/AuthContext';
import { SeasonProvider } from './contexts/SeasonContext';
import Payments from './pages/Payments';
import ChangePassword from './pages/ChangePassword';
import AccountSettings from './pages/AccountSettings';
import CoordinatorDashboard from './components/coordinator/CoordinatorDashboard';
import ConfirmShift from './components/ConfirmShift';
import PayConfirm from './components/PayConfirm';

// New Staff Components
import GoalieLayout from './components/GoalieLayout';
import RefereeLayout from './components/RefereeLayout';
import ScorekeeperContent from './components/ScorekeeperContent';
import ScorekeeperLayout from './components/ScorekeeperLayout';
import Signup from './components/Signup';
import GoalieSchedulePage from './components/goalie/GoalieSchedulePage';
import RefereeSchedulePage from './components/referee/RefereeSchedulePage';
import ScorekeeperSchedulePage from './components/scorekeeper/ScorekeeperSchedulePage';

// User Shift Management Components
import ForgotPassword from './components/ForgotPassword';
import ResetPassword from './components/ResetPassword';
import GoalieShiftSignup from './components/user/GoalieShiftSignup';
import Dashboard from './components/user/Dashboard';
import OpenSlots from './components/user/OpenSlots';
import GoalieAvailability from './components/user/GoalieAvailability';
import RefereeShiftSignup from './components/user/RefereeShiftSignup';
import ScorekeeperShiftSignup from './components/user/ScorekeeperShiftSignup';
import AnswerPage from './components/attendance/AnswerPage';
import GmHowToPage from './components/admin/howto/GmHowToPage';

const router = createBrowserRouter([
  {
    // Read-only draft board for GMs, scoped by an unguessable link rather than by role — a GM
    // is not flagged as one until finalize, which happens after the draft they want to watch.
    // Deliberately OUTSIDE PublicLayout: a 14-column board needs the whole width, and the site
    // nav is not useful to somebody watching picks land.
    path: "/draft/watch",
    element: <DraftWatch />
  },
  {
    // Where a GM rates the new players at the draft skate. No sign-in, for the same reason: they
    // open the commissioner's link and get a page of their own.
    path: "/draft/skate",
    element: <SkateSheet />
  },
  {
    path: "/",
    element: <PublicLayout />,
    children: [
      { index: true, element: <Home /> },
      { path: "seasons", element: <SeasonsPage /> },
      { path: "teams", element: <TeamsPage /> },
      { path: "teams/:teamId", element: <TeamRosterPage /> },
      { path: "players", element: <PlayersPage /> },
      { path: "standings", element: <StandingsPage /> },
      { path: "schedule", element: <SchedulePage /> },
      { path: "game/:gameId/preview", element: <GamePreview /> },
      { path: "game/:gameId/recap", element: <GameRecap /> },
      { path: "game/:gameId/live", element: <LiveScoreEntry readOnly /> },
      { path: "rules", element: <RulesPage /> },
      { path: "privacy", element: <PrivacyPage /> },

      // Public Staff Signups
      // Unified Signup
      { path: "signup", element: <Signup /> },
      { path: "forgot-password", element: <ForgotPassword /> },
      { path: "reset-password", element: <ResetPassword /> },
      { path: "shift-confirm", element: <ConfirmShift /> },
      { path: "pay-confirm", element: <PayConfirm /> },
      { path: "attendance", element: <AnswerPage /> },
      { path: "how-to/:topicId", element: <GmHowToPage /> },

      // Legacy Routes - Redirect to unified signup
      { path: "referee/signup", element: <Signup /> },
      { path: "scorekeeper/signup", element: <Signup /> },
      { path: "goalie/signup", element: <Signup /> },

      // Unified Dashboard (any authenticated user) — rendered within the public chrome
      { path: "dashboard", element: <ProtectedRoute><Dashboard /></ProtectedRoute> },

      ...(import.meta.env.VITE_PAYMENT_DEMO === 'true' ? [
        { path: "account/payments", element: <ProtectedRoute><Payments /></ProtectedRoute> }
      ] : []),

      // Account Settings (any authenticated user) — rendered within the public chrome
      { path: "account", element: <ProtectedRoute><AccountSettings /></ProtectedRoute> }
    ]
  },

  // Protected GM Routes
  {
    path: "/gm",
    element: (
      <ProtectedRoute requiredRoles={['GM']}>
        <GMLayout />
      </ProtectedRoute>
    ),
    children: [
      { index: true, element: <GMDashboard /> },
      { path: "team", element: <GMTeam /> },
      { path: "schedule", element: <GMSchedule /> }
    ]
  },

  // Protected Referee Routes
  {
    path: "/referee",
    element: (
      <ProtectedRoute requiredRoles={['REFEREE']}>
        <RefereeLayout />
      </ProtectedRoute>
    ),
    children: [
      { index: true, element: <RefereeSchedulePage /> }
    ]
  },

  // Protected Scorekeeper Routes
  {
    path: "/scorekeeper",
    element: (
      <ProtectedRoute requiredRoles={['SCOREKEEPER','LEAGUE_ADMIN','ADMIN']}>
        <ScorekeeperLayout />
      </ProtectedRoute>
    ),
    children: [
      { index: true, element: <ScorekeeperSchedulePage /> },
      { path: "games", element: <ScorekeeperContent /> },
      { path: "game/:gameId", element: <LiveScoreEntry /> }
    ]
  },

  // Protected Goalie Routes
  {
    path: "/goalie",
    element: (
      <ProtectedRoute requiredRoles={['GOALIE']}>
        <GoalieLayout />
      </ProtectedRoute>
    ),
    children: [
      { index: true, element: <GoalieSchedulePage /> }
    ]
  },

  // Retired: PlayerDashboard + UserDashboard are superseded by the unified /dashboard (v4).
  { path: "/user", element: <Navigate to="/dashboard" replace /> },
  { path: "/user/shifts", element: <Navigate to="/dashboard" replace /> },
  {
    path: "/user/goalie",
    element: (
      <ProtectedRoute requiredRoles={['GOALIE']}>
        <GoalieShiftSignup />
      </ProtectedRoute>
    )
  },
  // v3: positive weekly goalie availability (replaces the date-based GoalieShiftSignup UI)
  {
    path: "/user/goalie-availability",
    element: (
      <ProtectedRoute requiredRoles={['GOALIE']}>
        <GoalieAvailability />
      </ProtectedRoute>
    )
  },
  // v3: ref/scorekeeper self sign-up for open shifts
  {
    path: "/user/open-slots",
    element: (
      <ProtectedRoute requiredRoles={['REF', 'SCOREKEEPER']}>
        <OpenSlots />
      </ProtectedRoute>
    )
  },
  // Same page, pointed at the tournament's season. A separate route rather than a query param so
  // it can be linked to directly and so the two boards keep independent filter state. The page
  // resolves the current tournament itself -- one runs per year, so there is nothing to pick.
  {
    path: "/user/open-slots/tournament",
    element: (
      <ProtectedRoute requiredRoles={['REF', 'SCOREKEEPER']}>
        <OpenSlots mode="tournament" />
      </ProtectedRoute>
    )
  },
  {
    // Retired: refs now self-sign-up via Open Slots (v3). Redirect any old links/bookmarks.
    path: "/user/ref-availability",
    element: <Navigate to="/user/open-slots" replace />
  },
  {
    path: "/user/referee",
    element: (
      <ProtectedRoute requiredRoles={['REF']}>
        <RefereeShiftSignup />
      </ProtectedRoute>
    )
  },
  {
    path: "/user/scorekeeper",
    element: (
      <ProtectedRoute requiredRoles={['SCOREKEEPER']}>
        <ScorekeeperShiftSignup />
      </ProtectedRoute>
    )
  },

  // Protected Admin Routes
  {
    path: "/admin",
    element: (
      <ProtectedRoute requiredRoles={['ADMIN','LEAGUE_ADMIN']} orCommissioner>
        <AdminDashboard />
      </ProtectedRoute>
    )
  },
  {
    path: "/admin/schedule",
    element: (
      <ProtectedRoute requiredRoles={['ADMIN','LEAGUE_ADMIN']}>
        <AdminLayout>
          <ScheduleManager />
        </AdminLayout>
      </ProtectedRoute>
    )
  },
  {
    path: "/admin/teams/:teamId",
    element: (
      <ProtectedRoute requiredRoles={['ADMIN','LEAGUE_ADMIN']}>
        <AdminLayout activeTab="teams">
          <TeamDetails onBack={() => window.history.back()} />
        </AdminLayout>
      </ProtectedRoute>
    )
  },

  // Coordinator Route (goalie/ref/scorekeeper coordinators + admin)
  {
    path: "/coordinator",
    element: (
      <ProtectedRoute requiredRoles={['GOALIE_COORDINATOR', 'REF_COORDINATOR', 'SCOREKEEPER_COORDINATOR', 'LEAGUE_ADMIN','ADMIN']}>
        <CoordinatorDashboard />
      </ProtectedRoute>
    )
  },

  // Change Password Route
  {
    path: "/change-password",
    element: <ChangePassword />
  },

  // The C League Classic microsite.
  //
  // A SIBLING of the "/" PublicLayout route, not a child: the tournament has entirely its own
  // chrome, nav and identity, and exactly one outbound link back to the league site. Auth is
  // shared, which is deliberate and is not a tie between tournament and season teams.
  //
  // Team pages are /teams/:teamId, not the design prototype's ?team={name} — team names are not
  // unique across years and are user-editable.
  //
  // No nginx change is needed for these paths: the frontend container already serves the SPA for
  // any unmatched path via try_files.
  {
    path: "/tournaments",
    element: <TournamentLayout />,
    children: [
      { index: true, element: <TournamentHome /> },
      { path: "archive", element: <TournamentArchive /> },
      { path: ":slug", element: <TournamentHome /> },
      { path: ":slug/bracket", element: <TournamentBracket /> },
      { path: ":slug/schedule", element: <TournamentSchedule /> },
      { path: ":slug/teams", element: <TournamentTeams /> },
      { path: ":slug/teams/:teamId", element: <TournamentTeamRoster /> },
      { path: ":slug/players", element: <TournamentPlayers /> },
      { path: ":slug/rules", element: <TournamentRules /> },
    ]
  }
]);

import VersionChecker from './components/common/VersionChecker';

function App() {
  return (
    <AuthProvider>
      <SeasonProvider>
        <VersionChecker />
        <RouterProvider router={router} />
      </SeasonProvider>
    </AuthProvider>
  );
}

export default App;
