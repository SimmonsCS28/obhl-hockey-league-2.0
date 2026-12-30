import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../services/api';
import { useSeason } from '../contexts/SeasonContext';
import RoleManagement from './RoleManagement';
import SamePersonTab from './SamePerson';
import UserGenerationTab from './UserGenerationTab';
import './UserManagement.css';
import UserModal from './UserModal';

const UserManagement = () => {
    const [activeTab, setActiveTab] = useState('users');
    const [users, setUsers] = useState([]);
    const [roles, setRoles] = useState([]);
    const [selectedRole, setSelectedRole] = useState('all');
    const [selectedStatus, setSelectedStatus] = useState('all');
    const [selectedPasswordChange, setSelectedPasswordChange] = useState('all');
    const [searchQuery, setSearchQuery] = useState('');
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [selectedUser, setSelectedUser] = useState(null);
    const [showModal, setShowModal] = useState(false);
    const [isCreating, setIsCreating] = useState(false);

    const [sortConfig, setSortConfig] = useState({ key: 'username', direction: 'ascending' });

    // League filter. 'all' lists every account and is where the page opens: one login spans
    // every league and season. 'season' follows the admin top-bar picker and lists only that
    // season's members (players, GMs and the league's staff appointments).
    const { allSeasons, selectedSeasonId } = useSeason();
    const selectedSeason = allSeasons?.find(s => s.id === selectedSeasonId) || null;
    const [leagueScope, setLeagueScope] = useState('all');
    const membersOf = leagueScope === 'season' && selectedSeason ? selectedSeason.id : null;
    const loadSeq = useRef(0);

    const loadUsers = useCallback(async () => {
        // Switching leagues quickly can return answers out of order; keep only the latest.
        const seq = ++loadSeq.current;
        try {
            setLoading(true);
            setError(null);
            const data = await api.getUsers(membersOf ? { seasonId: membersOf, members: true } : {});
            if (seq === loadSeq.current) setUsers(data);
        } catch (err) {
            if (seq === loadSeq.current) setError(err.message || 'Failed to load users');
        } finally {
            if (seq === loadSeq.current) setLoading(false);
        }
    }, [membersOf]);

    useEffect(() => {
        loadUsers();
    }, [loadUsers]);

    useEffect(() => {
        loadRoles();
    }, []);

    // Loaded with the page, so the tab can say that somebody is waiting for an answer.
    const [samePairs, setSamePairs] = useState(null);
    const [sameError, setSameError] = useState('');
    const loadSamePairs = useCallback(async () => {
        try {
            setSamePairs(await api.getPossiblySamePeople());
            setSameError('');
        } catch (err) {
            setSameError(err.message || 'Could not check for people who are here twice.');
        }
    }, []);
    useEffect(() => { loadSamePairs(); }, [loadSamePairs]);
    const reloadPeople = () => Promise.all([loadUsers(), loadSamePairs()]);

    const loadRoles = async () => {
        try {
            const data = await api.getRoles();
            setRoles(data);
        } catch (err) {
            console.error('Failed to load roles:', err);
        }
    };

    const handleCreateUser = () => {
        setSelectedUser(null);
        setIsCreating(true);
        setShowModal(true);
    };

    const handleEditUser = (user) => {
        setSelectedUser(user);
        setIsCreating(false);
        setShowModal(true);
    };

    const handleDeleteUser = async (user) => {
        if (!window.confirm(`Are you sure you want to deactivate ${user.username}? This will mark them as inactive.`)) {
            return;
        }

        try {
            await api.deleteUser(user.id);
            await loadUsers();
        } catch (err) {
            alert('Failed to deactivate user: ' + err.message);
        }
    };

    const handleModalClose = (userSaved) => {
        setShowModal(false);
        setSelectedUser(null);
        setIsCreating(false);
        if (userSaved) {
            reloadPeople();
        }
    };

    const getRoleBadgeClass = (role) => {
        const roleClasses = {
            'ADMIN': 'role-admin',
            'SCOREKEEPER': 'role-scorekeeper',
            'GM': 'role-gm',
            'REF': 'role-ref',
            'USER': 'role-user'
        };
        return roleClasses[role] || 'role-user';
    };

    const requestSort = (key) => {
        let direction = 'ascending';
        if (sortConfig.key === key && sortConfig.direction === 'ascending') {
            direction = 'descending';
        }
        setSortConfig({ key, direction });
    };

    const getClassNamesFor = (name) => {
        if (!sortConfig) {
            return;
        }
        return sortConfig.key === name ? sortConfig.direction : undefined;
    };

    const filteredUsers = users.filter(user => {
        // Role filter
        if (selectedRole !== 'all') {
            const hasRole = (user.roles && user.roles.includes(selectedRole)) || user.role === selectedRole;
            if (!hasRole) return false;
        }

        // Status filter
        if (selectedStatus !== 'all') {
            const isActive = selectedStatus === 'active';
            if (user.isActive !== isActive) return false;
        }

        // Password Change filter
        if (selectedPasswordChange !== 'all') {
            const mustChange = selectedPasswordChange === 'required';
            if (user.mustChangePassword !== mustChange) return false;
        }

        // Name / username / email search. Every word must appear somewhere, so "Robert Smith"
        // still finds an account saved as "Bob Smith" whose login is robertsmith@...
        if (searchQuery.trim()) {
            const haystack = `${user.firstName || ''} ${user.lastName || ''} ${user.username || ''} ${user.email || ''}`.toLowerCase();
            const words = searchQuery.trim().toLowerCase().split(/\s+/);
            if (!words.every(word => haystack.includes(word))) return false;
        }

        return true;
    });

    const sortedUsers = [...filteredUsers].sort((a, b) => {
        let aValue, bValue;
        if (sortConfig.key === 'name') {
            aValue = `${a.firstName || ''} ${a.lastName || ''}`.trim().toLowerCase();
            bValue = `${b.firstName || ''} ${b.lastName || ''}`.trim().toLowerCase();
        } else {
            aValue = a[sortConfig.key];
            bValue = b[sortConfig.key];
        }

        // Handle string comparison case-insensitively
        if (typeof aValue === 'string') aValue = aValue.toLowerCase();
        if (typeof bValue === 'string') bValue = bValue.toLowerCase();

        if (aValue < bValue) {
            return sortConfig.direction === 'ascending' ? -1 : 1;
        }
        if (aValue > bValue) {
            return sortConfig.direction === 'ascending' ? 1 : -1;
        }
        return 0;
    });

    if (loading && activeTab === 'users' && users.length === 0) {
        return <div className="user-management-loading">Loading users...</div>;
    }

    if (error) {
        return <div className="user-management-error">Error: {error}</div>;
    }

    return (
        <div className="user-management">
            <div className="user-management-header">
                <h2>User Management</h2>
            </div>

            <div className="user-management-tabs">
                <button
                    className={`tab-button ${activeTab === 'users' ? 'active' : ''}`}
                    onClick={() => setActiveTab('users')}
                >
                    Manage Users
                </button>
                <button
                    className={`tab-button ${activeTab === 'generate' ? 'active' : ''}`}
                    onClick={() => setActiveTab('generate')}
                >
                    Generate Users
                </button>
                <button
                    className={`tab-button ${activeTab === 'same' ? 'active' : ''}`}
                    onClick={() => setActiveTab('same')}
                >
                    Same Person?{samePairs?.length > 0 && ` (${samePairs.length})`}
                </button>
                <button
                    className={`tab-button ${activeTab === 'roles' ? 'active' : ''}`}
                    onClick={() => setActiveTab('roles')}
                >
                    Roles
                </button>
            </div>

            {activeTab === 'users' && (
                <>
                    <div className="tab-header">
                        <div className="user-management-filters-row">
                            <div className="user-management-filter-item">
                                <label htmlFor="league-filter">League:</label>
                                <select
                                    id="league-filter"
                                    value={membersOf ? 'season' : 'all'}
                                    onChange={(e) => setLeagueScope(e.target.value)}
                                    className="filter-select"
                                    title="Members of the season picked in the top bar, or every account"
                                >
                                    <option value="all">All leagues (every account)</option>
                                    {selectedSeason && (
                                        <option value="season">{selectedSeason.leagueCode} · {selectedSeason.name}</option>
                                    )}
                                </select>
                            </div>

                            <div className="user-management-filter-item">
                                <label htmlFor="role-filter">Role:</label>
                                <select
                                    id="role-filter"
                                    value={selectedRole}
                                    onChange={(e) => setSelectedRole(e.target.value)}
                                    className="filter-select"
                                >
                                    <option value="all">All</option>
                                    {roles.map(role => (
                                        <option key={role.id} value={role.name}>
                                            {role.name}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div className="user-management-filter-item">
                                <label htmlFor="status-filter">Status:</label>
                                <select
                                    id="status-filter"
                                    value={selectedStatus}
                                    onChange={(e) => setSelectedStatus(e.target.value)}
                                    className="filter-select"
                                >
                                    <option value="all">All</option>
                                    <option value="active">Active</option>
                                    <option value="inactive">Inactive</option>
                                </select>
                            </div>

                            <div className="user-management-filter-item">
                                <label htmlFor="pwd-filter">Password:</label>
                                <select
                                    id="pwd-filter"
                                    value={selectedPasswordChange}
                                    onChange={(e) => setSelectedPasswordChange(e.target.value)}
                                    className="filter-select"
                                >
                                    <option value="all">All</option>
                                    <option value="required">Change Required</option>
                                    <option value="not_required">OK</option>
                                </select>
                            </div>

                            <div className="user-management-filter-item um-search-item">
                                <div className="um-search-wrapper">
                                    <span className="um-search-icon">🔍</span>
                                    <input
                                        id="user-search"
                                        type="text"
                                        placeholder="Search name, username or email..."
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                        className="um-search-input"
                                    />
                                    {searchQuery && (
                                        <button
                                            className="um-search-clear"
                                            onClick={() => setSearchQuery('')}
                                            title="Clear search"
                                        >✕</button>
                                    )}
                                </div>
                            </div>

                            <div className="user-management-filter-item user-count-wrapper">
                                <span className="user-count">
                                    Total Users: <strong>{sortedUsers.length}</strong>
                                </span>
                            </div>
                        </div>
                        <button className="btn-create-user" onClick={handleCreateUser}>
                            + Add User
                        </button>
                    </div>

                    <div className="users-table-container">
                        <table className="users-table">
                            <thead>
                                <tr>
                                    <th onClick={() => requestSort('name')} className={getClassNamesFor('name')}>
                                        Name {sortConfig.key === 'name' && (sortConfig.direction === 'ascending' ? '▲' : '▼')}
                                    </th>
                                    <th onClick={() => requestSort('username')} className={getClassNamesFor('username')}>
                                        Username {sortConfig.key === 'username' && (sortConfig.direction === 'ascending' ? '▲' : '▼')}
                                    </th>
                                    <th onClick={() => requestSort('email')} className={getClassNamesFor('email')}>
                                        Email {sortConfig.key === 'email' && (sortConfig.direction === 'ascending' ? '▲' : '▼')}
                                    </th>
                                    <th>Roles</th>
                                    <th onClick={() => requestSort('isActive')} className={getClassNamesFor('isActive')}>
                                        Status {sortConfig.key === 'isActive' && (sortConfig.direction === 'ascending' ? '▲' : '▼')}
                                    </th>
                                    <th onClick={() => requestSort('mustChangePassword')} className={getClassNamesFor('mustChangePassword')}>
                                        Password Change {sortConfig.key === 'mustChangePassword' && (sortConfig.direction === 'ascending' ? '▲' : '▼')}
                                    </th>
                                    <th onClick={() => requestSort('createdAt')} className={getClassNamesFor('createdAt')}>
                                        Created {sortConfig.key === 'createdAt' && (sortConfig.direction === 'ascending' ? '▲' : '▼')}
                                    </th>
                                    <th onClick={() => requestSort('lastLogin')} className={getClassNamesFor('lastLogin')}>
                                        Last Login {sortConfig.key === 'lastLogin' && (sortConfig.direction === 'ascending' ? '▲' : '▼')}
                                    </th>
                                    <th>Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {sortedUsers.length === 0 ? (
                                    <tr>
                                        <td colSpan="8" className="no-users">
                                            No users found
                                        </td>
                                    </tr>
                                ) : (
                                    sortedUsers.map(user => (
                                        <tr key={user.id}>
                                            <td>{[user.firstName, user.lastName].filter(Boolean).join(' ') || '—'}</td>
                                            <td className="username-col">{user.username}</td>
                                            <td>{user.email}</td>
                                            <td>
                                                {user.roles && user.roles.length > 0 ? (
                                                    user.roles.map((roleName, index) => (
                                                        <span key={index} className={`role-badge ${getRoleBadgeClass(roleName)}`} style={{ marginRight: '4px' }}>
                                                            {roleName}
                                                        </span>
                                                    ))
                                                ) : (
                                                    <span className={`role-badge ${getRoleBadgeClass(user.role)}`}>
                                                        {user.role}
                                                    </span>
                                                )}
                                            </td>
                                            <td>
                                                <span className={`status-badge ${user.isActive ? 'active' : 'inactive'}`}>
                                                    {user.isActive ? 'Active' : 'Inactive'}
                                                </span>
                                            </td>
                                            <td>
                                                {user.mustChangePassword ? (
                                                    <span className="password-warning">⚠️ Yes</span>
                                                ) : (
                                                    <span className="password-ok">No</span>
                                                )}
                                            </td>
                                            <td>{new Date(user.createdAt).toLocaleDateString()}</td>
                                            <td>
                                                {user.lastLogin 
                                                    ? `${new Date(user.lastLogin).toLocaleDateString()} ${new Date(user.lastLogin).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                                                    : 'Never'}
                                            </td>
                                            <td className="actions-col">
                                                <button
                                                    className="btn-edit"
                                                    onClick={() => handleEditUser(user)}
                                                >
                                                    Edit
                                                </button>
                                                <button
                                                    className="btn-delete"
                                                    onClick={() => handleDeleteUser(user)}
                                                >
                                                    Deactivate
                                                </button>
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>

                    {showModal && (
                        <UserModal
                            user={selectedUser}
                            isCreating={isCreating}
                            onClose={handleModalClose}
                        />
                    )}
                </>
            )}

            {activeTab === 'generate' && (
                <UserGenerationTab onUserGenerated={reloadPeople} />
            )}

            {activeTab === 'same' && <SamePersonTab pairs={samePairs} error={sameError} onAnswered={reloadPeople} />}

            {activeTab === 'roles' && <RoleManagement />}
        </div>
    );
};

export default UserManagement;
