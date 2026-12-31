import { useState } from 'react';
import { VolunteerRequests } from './VolunteerRequests';
import { useSeason } from '../contexts/SeasonContext';
import { useAuth } from '../contexts/AuthContext';
import { useSearchParams } from 'react-router-dom';
import { canOpenAdminTool } from '../utils/leagueSelection';
import AdminOverview from './admin/AdminOverview';
import AdminAssignments from './admin/AdminAssignments';
import AttendanceAdmin from './admin/AttendanceAdmin';
import StaffPayAdmin from './admin/StaffPayAdmin';
import AdminStandings from './admin/AdminStandings';
import GameManagementAdmin from './admin/GameManagementAdmin';
import AdminLayout from './AdminLayout';
import DraftDashboard from './admin/draft/DraftDashboard';
import DraftSkatePage from './admin/draft/DraftSkatePage';
import PlayerManagement from './PlayerManagement';
import ScorekeeperContent from './ScorekeeperContent';
import SeasonManagement from './SeasonManagement';
import TeamManagement from './TeamManagement';
import UserManagement from './UserManagement';
import AnnouncementsManagement from './admin/AnnouncementsManagement';
import HighlightsManagement from './admin/HighlightsManagement';
import LeagueRulesAdmin from './LeagueRulesAdmin';
import HolidayThemesAdmin from './admin/HolidayThemesAdmin';
import HowToPage from './admin/howto/HowToPage';
import TournamentAdmin from './admin/tournament/TournamentAdmin';
import TournamentDraft from './admin/tournament/TournamentDraft';
import TournamentScheduleAdmin from './admin/tournament/TournamentScheduleAdmin';

function AdminDashboard() {
    const { user } = useAuth();
    const { selectedSeason } = useSeason();
    const [searchParams] = useSearchParams();
    const [staffChanges, setStaffChanges] = useState(0);
    const tabFromUrl = searchParams.get('tab');
    // Map legacy tab id to new equivalent; derive directly from URL (no intermediate state)
    const requested = tabFromUrl === 'gameManagement' ? 'livescore' : (tabFromUrl || 'overview');

    const activeTab = [requested, 'teams'].find(tab => canOpenAdminTool(user, tab)) || 'draft';
    return (
        <AdminLayout activeTab={activeTab}>
            {activeTab === 'overview' && <AdminOverview />}
            {activeTab === 'livescore' && <ScorekeeperContent />}
            {activeTab === 'gamemgmt' && <GameManagementAdmin />}
            {activeTab === 'assignments' && <>{selectedSeason?.leagueCode && <VolunteerRequests key={selectedSeason.leagueCode} league={selectedSeason.leagueCode} review onApproved={() => setStaffChanges(n => n + 1)} />}<AdminAssignments staffChanges={staffChanges} /></>}
            {activeTab === 'attendance' && <AttendanceAdmin />}
            {activeTab === 'standings' && <AdminStandings />}
            {activeTab === 'teams' && <TeamManagement />}
            {activeTab === 'players' && <PlayerManagement />}
            {activeTab === 'seasons' && <SeasonManagement />}
            {activeTab === 'draft-skate' && <DraftSkatePage />}
            {activeTab === 'draft' && <DraftDashboard />}
            {activeTab === 'users' && <UserManagement />}
            {activeTab === 'staffpay' && <StaffPayAdmin />}
            {activeTab === 'announcements' && <AnnouncementsManagement />}
            {activeTab === 'highlights' && <HighlightsManagement />}
            {activeTab === 'rules' && <LeagueRulesAdmin />}
            {activeTab === 'holidays' && <HolidayThemesAdmin />}
            {activeTab === 'how-to' && <HowToPage />}
            {activeTab === 'tournament' && <TournamentAdmin />}
            {activeTab === 'tournament-draft' && <TournamentDraft />}
            {activeTab === 'tournament-schedule' && <TournamentScheduleAdmin />}
        </AdminLayout>
    );
}

export default AdminDashboard;
