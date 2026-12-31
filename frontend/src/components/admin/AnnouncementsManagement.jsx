import React, { useState, useEffect } from 'react';
import ReactQuill from 'react-quill-new';
import 'react-quill-new/dist/quill.snow.css';
import api, { request } from '../../services/api';
import HowToLink from './howto/HowToLink';
import { addDays, fixLinks, leagueToday, postStatus } from '../../utils/announcements';
import './AnnouncementsManagement.css';

const STATUS = {
    live: { label: '🟢 Live', hint: 'Showing on the home page. Click to take it down.' },
    scheduled: { label: '🟡 Scheduled', hint: 'Goes up on its start date. Click to take it down.' },
    ended: { label: '⚪ Ended', hint: 'Its end date has passed. Click to change the dates.' },
    hidden: { label: '⚪ Inactive', hint: 'Taken down. Click to put it back up.' },
};

function AnnouncementsManagement() {
    const [announcements, setAnnouncements] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [showForm, setShowForm] = useState(false);

    const [leagues, setLeagues] = useState([]);
    const [audience, setAudience] = useState('');
    useEffect(() => {
        request('/session-catalog').then(catalog => setLeagues(catalog.leagues))
            .catch(() => setError('Could not load league audiences.'));
    }, []);
    const audienceName = id => id == null ? 'OBHL-wide' : leagues.find(l => l.id === id)?.name || 'League ' + id;

    // Form state
    const [currentAnnouncement, setCurrentAnnouncement] = useState(null);
    const [title, setTitle] = useState('');
    const [content, setContent] = useState('');
    const [isActive, setIsActive] = useState(true);
    const [startDate, setStartDate] = useState('');
    const [endDate, setEndDate] = useState('');

    const modules = {
        toolbar: [
            [{ 'header': [1, 2, 3, false] }],
            ['bold', 'italic', 'underline', 'strike'],
            [{ 'list': 'ordered'}, { 'list': 'bullet' }],
            ['link', 'clean']
        ]
    };

    useEffect(() => {
        loadAnnouncements();
    }, []);

    const loadAnnouncements = async () => {
        try {
            setLoading(true);
            const data = await api.getAnnouncements(false); // get all including inactive
            setAnnouncements(data);
        } catch (err) {
            setError(err.message || 'Failed to load announcements');
            console.error(err);
        } finally {
            setLoading(false);
        }
    };

    const handleAddClick = () => {
        setCurrentAnnouncement(null);
        setAudience('');
        setTitle('');
        setContent('');
        setIsActive(true);
        setStartDate(leagueToday());
        setEndDate(addDays(leagueToday(), 14));
        setShowForm(true);
    };

    const handleEditClick = (ann) => {
        setCurrentAnnouncement(ann);
        setAudience(ann.leagueDefinitionId ?? '');
        setTitle(ann.title);
        setContent(ann.content);
        setIsActive(ann.isActive);
        setStartDate(ann.startDate || '');
        setEndDate(ann.endDate || '');
        setShowForm(true);
    };

    const handleCancel = () => {
        setShowForm(false);
        setCurrentAnnouncement(null);
    };

    const handleSubmit = async (e) => {
        e.preventDefault();

        if (!title.trim() || !content.trim() || content === '<p><br></p>') {
            alert('Title and content are required.');
            return;
        }

        if (startDate && endDate && endDate < startDate) {
            alert('End date must be on or after the start date.');
            return;
        }

        try {
            const payload = {
                title,
                content: fixLinks(content),
                isActive,
                leagueDefinitionId: audience === '' ? null : Number(audience),
                authorId: null,
                authorName: 'Admin',
                startDate: startDate || null,
                endDate: endDate || null,
            };

            if (currentAnnouncement) {
                await api.updateAnnouncement(currentAnnouncement.id, payload);
            } else {
                await api.createAnnouncement(payload);
            }

            await loadAnnouncements();
            setShowForm(false);
        } catch (err) {
            alert(err.message || 'Failed to save announcement');
            console.error(err);
        }
    };

    const handleDelete = async (id) => {
        if (window.confirm('Are you sure you want to delete this announcement?')) {
            try {
                await api.deleteAnnouncement(id);
                await loadAnnouncements();
            } catch (err) {
                alert(err.message || 'Failed to delete announcement');
                console.error(err);
            }
        }
    };

    const handleToggleActive = async (id, currentStatus) => {
        try {
            await api.toggleAnnouncementActive(id, !currentStatus);
            await loadAnnouncements();
        } catch (err) {
            alert(err.message || 'Failed to update status');
            console.error(err);
        }
    };

    const formatDate = (dateString) => {
        if (!dateString) return '—';
        // Handle both LocalDate (YYYY-MM-DD) and LocalDateTime strings
        const d = new Date(dateString.length === 10 ? dateString + 'T12:00:00' : (dateString.endsWith('Z') ? dateString : dateString + 'Z'));
        return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    };

    return (
        <div className="announcements-management">
            <div className="management-header">
                <h2>📢 Announcements Management</h2>
                <div className="header-actions">
                    <HowToLink topic="news-and-highlights" />
                    <button onClick={handleAddClick} className="btn-add-announcement">
                        + New Announcement
                    </button>
                </div>
            </div>

            {error && <div className="error-message">{error}</div>}

            {showForm && (
                <div className="announcement-form-card">
                    <h3>{currentAnnouncement ? 'Edit Announcement' : 'Create Announcement'}</h3>
                    <form onSubmit={handleSubmit} className="announcement-form">
                        <div className="form-group">
                            <label htmlFor="announcement-audience">Audience</label>
                            <select id="announcement-audience" value={audience} onChange={e => setAudience(e.target.value)}>
                                <option value="">OBHL-wide · all leagues</option>
                                {leagues.map(league => <option key={league.id} value={league.id}>{league.name}</option>)}
                            </select>
                        </div>
                        <div className="form-group">
                            <label>Title</label>
                            <input
                                type="text"
                                value={title}
                                onChange={(e) => setTitle(e.target.value)}
                                placeholder="E.g., Winter Season Registration Open!"
                                required
                            />
                        </div>

                        <div className="form-group">
                            <label>Content</label>
                            <div className="editor-container">
                                <ReactQuill
                                    theme="snow"
                                    value={content}
                                    onChange={setContent}
                                    modules={modules}
                                />
                            </div>
                        </div>

                        <div className="form-row">
                            <div className="form-group">
                                <label>Display Start Date</label>
                                <input
                                    type="date"
                                    value={startDate}
                                    onChange={(e) => setStartDate(e.target.value)}
                                />
                                <span className="field-hint">Leave blank to show immediately</span>
                            </div>
                            <div className="form-group">
                                <label>Display End Date</label>
                                <input
                                    type="date"
                                    value={endDate}
                                    onChange={(e) => setEndDate(e.target.value)}
                                />
                                <span className="field-hint">Leave blank to show indefinitely</span>
                            </div>
                        </div>

                        <div className="form-group checkbox-group">
                            <label>
                                <input
                                    type="checkbox"
                                    checked={isActive}
                                    onChange={(e) => setIsActive(e.target.checked)}
                                />
                                Active (manual on/off override)
                            </label>
                        </div>

                        <div className="form-actions">
                            <button type="submit" className="btn-save">Save Announcement</button>
                            <button type="button" onClick={handleCancel} className="btn-cancel">Cancel</button>
                        </div>
                    </form>
                </div>
            )}

            {!showForm && (
                <div className="announcements-table-container">
                    {loading ? (
                        <div className="loading">Loading announcements...</div>
                    ) : announcements.length === 0 ? (
                        <div className="empty-state">No announcements found. Create one to get started!</div>
                    ) : (
                        <table className="announcements-table">
                            <thead>
                                <tr>
                                    <th>Status</th>
                                    <th>Title</th>
                                    <th>Audience</th>
                                    <th>Start Date</th>
                                    <th>End Date</th>
                                    <th>Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {announcements.map(ann => {
                                    const status = postStatus(ann);
                                    return <tr key={ann.id} className={status !== 'live' ? 'inactive-row' : ''}>
                                        <td>
                                            <button
                                                className={`status-toggle ${status === 'live' ? 'active' : 'inactive'}`}
                                                onClick={() => status === 'ended' ? handleEditClick(ann) : handleToggleActive(ann.id, ann.isActive)}
                                                title={STATUS[status].hint}
                                            >
                                                {STATUS[status].label}
                                            </button>
                                        </td>
                                        <td><strong>{ann.title}</strong></td>
                                        <td>{audienceName(ann.leagueDefinitionId)}</td>
                                        <td>{formatDate(ann.startDate)}</td>
                                        <td>{formatDate(ann.endDate)}</td>
                                        <td className="actions-cell">
                                            <button onClick={() => handleEditClick(ann)} className="btn-edit-small">Edit</button>
                                            <button onClick={() => handleDelete(ann.id)} className="btn-delete-small">Delete</button>
                                        </td>
                                    </tr>;
                                })}
                            </tbody>
                        </table>
                    )}
                </div>
            )}
        </div>
    );
}

export default AnnouncementsManagement;
