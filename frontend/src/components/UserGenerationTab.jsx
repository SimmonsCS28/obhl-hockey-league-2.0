import { useRef, useState } from 'react';
import { generatePreview, generateUsers, importGoalies, personAlsoUses, previewGoalieImport, syncGoalieRoster } from '../services/api';
import { useSeason } from '../contexts/SeasonContext';
import { readGoalieCsv } from '../utils/goalieCsv';
import GoalieRoster, { GoalieRole } from './GoalieRoster';
import { SamePersonCard } from './SamePerson';
import './UserGenerationTab.css';

const goalieCounts = (roster) => {
    const fullTime = roster?.fullTime?.length ?? 0, subs = roster?.substitutes?.length ?? 0;
    return `${fullTime} full-time goalie${fullTime === 1 ? '' : 's'} and ${subs} sub${subs === 1 ? '' : 's'}`;
};

const UserGenerationTab = ({ onUserGenerated }) => {
    // Goalies go on the season picked in the top bar.
    const { selectedSeason } = useSeason();
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);

    // 'idle' -> 'reviewing' -> 'done'. Nothing is created before the list has been seen.
    const [phase, setPhase] = useState('idle');
    const [preview, setPreview] = useState(null); // { toCreate, maybeSame }
    const [resolving, setResolving] = useState(false);
    const [createdUsers, setCreatedUsers] = useState([]);
    const [ranEmpty, setRanEmpty] = useState(false);

    // Goalie Import State
    const [showGoalieModal, setShowGoalieModal] = useState(false);
    const [goalieCandidates, setGoalieCandidates] = useState([]);
    // Returning goalies: they get this season's player record at the rating they already
    // have, so they are shown for confirmation but never asked for a rating.
    const [goalieCarried, setGoalieCarried] = useState([]);
    // On a team in this league already. They are added as a sub, with nothing to choose.
    const [goalieSkaters, setGoalieSkaters] = useState([]);
    // Rows there is nothing to do for, kept so the modal can say who was left out rather
    // than silently shortening the list.
    const [goalieSkipped, setGoalieSkipped] = useState([]);
    // New by their email, but the name is already here. The import waits for an answer on each.
    const [goalieSame, setGoalieSame] = useState([]);
    const [goalieFile, setGoalieFile] = useState({ goalies: [], incomplete: [] });
    // Emails of the goalies in the file who only want to fill in. Everybody else is full-time.
    const [goalieSubs, setGoalieSubs] = useState([]);
    const [rosterUpdates, setRosterUpdates] = useState(0);
    const [importLoading, setImportLoading] = useState(false);
    const [importError, setImportError] = useState(null);
    const [importSuccess, setImportSuccess] = useState('');
    const fileInputRef = useRef(null);

    const loadPreview = async () => {
        const data = await generatePreview();
        const empty = data.toCreate.length === 0 && data.maybeSame.length === 0;
        setPreview(data);
        setRanEmpty(empty);
        setPhase(empty ? 'done' : 'reviewing');
    };

    const handleGenerate = async () => {
        setLoading(true);
        setError(null);
        setCreatedUsers([]);
        try {
            await loadPreview();
        } catch (err) {
            console.error('Error previewing users:', err);
            setError(err.message || 'Failed to preview user generation.');
        } finally {
            setLoading(false);
        }
    };

    // The answer is saved already, so the list only has to catch up.
    const handleAnswered = async () => {
        await loadPreview();
        if (onUserGenerated) onUserGenerated();
    };

    const handleConfirmGenerate = async () => {
        setResolving(true);
        setError(null);
        try {
            const users = await generateUsers();
            setCreatedUsers(users);
            setPhase('done');
            if (users.length > 0 && onUserGenerated) onUserGenerated();
        } catch (err) {
            console.error('Error generating users:', err);
            setError(err.message || 'Failed to generate users.');
        } finally {
            setResolving(false);
        }
    };

    const handleCancelReview = () => {
        setPhase('idle');
        setPreview(null);
    };

    const handleGoalieImportClick = () => {
        fileInputRef.current?.click();
    };

    const handleFileChange = (e) => {
        const file = e.target.files[0];
        if (!file) return;
        e.target.value = '';
        const reader = new FileReader();
        reader.onload = (event) => processGoalieCSV(event.target.result);
        reader.readAsText(file);
    };

    const processGoalieCSV = async (csvText) => {
        setImportError(null);
        setImportSuccess('');
        try {
            const { goalies, incomplete } = readGoalieCsv(csvText);
            if (goalies.length === 0) {
                setImportError('No goalies in that file have a name and an email.');
                return;
            }
            const file = { goalies, incomplete };
            setGoalieFile(file);
            await reviewGoalies(file);
        } catch (err) {
            console.error(err);
            setImportError(err.message || 'Failed to read that CSV file.');
        }
    };

    // The CSV carries no rating, so every row arrives at the default — which is only the right
    // rating for someone nobody has rated yet. The backend splits the file on that basis: new
    // goalies come back for the admin to rate, returning goalies come back with the rating they
    // already have, to be carried forward untouched. Runs again after "Same person", which can
    // turn a new goalie into a returning one; ratings already typed in are kept.
    const reviewGoalies = async ({ goalies, incomplete }, typed = []) => {
        setImportLoading(true);
        let result;
        try {
            result = await previewGoalieImport(goalies);
        } finally {
            setImportLoading(false);
        }
        const toImport = result.toImport || [];
        const carried = result.toCarryForward || [];
        const skaters = result.skaters || [];
        const skipped = [
            ...(result.alreadyInLeague || []),
            ...incomplete.map(goalie => ({ goalie, reason: goalie.email ? `No full name for ${goalie.email}` : 'No email in the file' }))
        ];

        if (toImport.length === 0 && carried.length === 0 && skaters.length === 0) {
            closeGoalieModal();
            const already = skipped.length - incomplete.length;
            setImportError([
                'Nothing to import.',
                already > 0 && `${already} goalie${already === 1 ? ' in that file is' : 's in that file are'} already on ${selectedSeason.name}.`,
                incomplete.length > 0 && `Left out: ${skipped.slice(already).map(s => `${s.goalie.firstName} ${s.goalie.lastName} (${s.reason})`.trim()).join(', ')}.`
            ].filter(Boolean).join(' '));
            return;
        }

        const rated = new Map(typed.map(g => [g.email, g.skillRating]));
        setGoalieCandidates(toImport.map(g => ({ ...g, skillRating: rated.get(g.email) ?? g.skillRating ?? 5 })));
        setGoalieCarried(carried);
        setGoalieSkaters(skaters);
        setGoalieSkipped(skipped);
        setGoalieSame(before => (result.maybeSame || []).map(m => ({
            ...m, someoneElse: before.some(b => b.fileEmail === m.fileEmail && b.personId === m.personId && b.someoneElse)
        })));
        setShowGoalieModal(true);
    };

    const goalieIsSame = async (row) => {
        setImportError(null);
        try {
            await personAlsoUses(row.personId, row.fileEmail);
            await reviewGoalies(goalieFile, goalieCandidates);
        } catch (err) {
            setImportError(err.message || 'That could not be saved.');
        }
    };

    const goalieIsNew = (row) =>
        setGoalieSame(rows => rows.map(r => (r.fileEmail === row.fileEmail ? { ...r, someoneElse: true } : r)));

    const goalieQuestions = goalieSame.filter(row => !row.someoneElse);
    const goalieName = (email) => {
        const g = goalieCandidates.find(c => c.email === email);
        return g ? `${g.firstName} ${g.lastName}` : email;
    };

    // The import settles the roster itself, so this is for a season imported before that
    // existed, or after a goalie is added to the Players page by hand.
    const handleSyncRoster = async () => {
        setImportError(null);
        setImportSuccess('');
        setImportLoading(true);
        try {
            const roster = await syncGoalieRoster();
            setRosterUpdates(n => n + 1);
            setImportSuccess(
                `${selectedSeason.name} has ${goalieCounts(roster)}` +
                (roster.playerRecordsCreated > 0
                    ? ` (${roster.playerRecordsCreated} rating${roster.playerRecordsCreated === 1 ? '' : 's'} carried onto this season).`
                    : '.')
            );
            if (onUserGenerated) onUserGenerated();
        } catch (err) {
            console.error('Error settling the goalie roster:', err);
            setImportError(err.message || 'Failed to settle the goalie roster');
        } finally {
            setImportLoading(false);
        }
    };

    const closeGoalieModal = () => {
        setShowGoalieModal(false);
        setGoalieCandidates([]);
        setGoalieCarried([]);
        setGoalieSkaters([]);
        setGoalieSkipped([]);
        setGoalieSame([]);
        setGoalieFile({ goalies: [], incomplete: [] });
        setGoalieSubs([]);
    };

    const handleSkillChange = (index, value) => {
        const rating = parseInt(value);
        if (rating < 1 || rating > 10) return;
        const updated = [...goalieCandidates];
        updated[index].skillRating = rating;
        setGoalieCandidates(updated);
    };

    const goalieRole = (goalie) => (
        <GoalieRole name={`${goalie.firstName} ${goalie.lastName}`} fullTime={!goalieSubs.includes(goalie.email)} disabled={importLoading}
            onChange={fullTime => setGoalieSubs(subs => (fullTime ? subs.filter(e => e !== goalie.email) : [...subs, goalie.email]))} />
    );

    const handleConfirmImport = async () => {
        const total = goalieCandidates.length + goalieCarried.length + goalieSkaters.length;
        const subs = goalieSubs.length + goalieSkaters.length;
        if (!confirm(`Add ${total} goalie${total === 1 ? '' : 's'} to ${selectedSeason.name}${subs > 0 ? `${subs === total ? '' : `, ${subs}`} as ${subs === 1 ? 'a sub' : 'subs'}` : ''}?`)) return;
        setImportLoading(true);
        setImportError(null);
        try {
            // Returning goalies go back too: they need this season's player record. The
            // backend re-derives which is which and re-reads their rating itself, so the
            // ratings sent with them are never the ones that get written.
            const result = await importGoalies([...goalieCandidates, ...[...goalieCarried, ...goalieSkaters].map(c => c.goalie)]
                .map(g => ({ ...g, substitute: goalieSubs.includes(g.email) })));
            setRosterUpdates(n => n + 1);
            const added = goalieCandidates.length, back = goalieCarried.length, skaters = goalieSkaters.length;
            setImportSuccess([
                added > 0 && `Added ${added} new goalie${added === 1 ? '' : 's'}.`,
                back > 0 && `Brought back ${back} returning goalie${back === 1 ? '' : 's'} at the rating they had.`,
                skaters > 0 && `Added ${skaters} skater${skaters === 1 ? '' : 's'} as ${skaters === 1 ? 'a sub' : 'subs'}.`,
                `${selectedSeason.name} has ${goalieCounts(result.roster)}.`
            ].filter(Boolean).join(' '));
            closeGoalieModal();
            if (onUserGenerated) onUserGenerated();
        } catch (err) {
            console.error('Error importing goalies:', err);
            setImportError(err.message || 'Failed to import goalies');
        } finally {
            setImportLoading(false);
        }
    };

    return (
        <div className="gen-tab">
            <div className="gen-card">
                <h3 className="gen-title">Auto-Generate Users</h3>
                <p className="gen-desc">
                    This tool checks the current and upcoming seasons for players who don&rsquo;t have a user account yet.
                    Finished seasons are left alone. If somebody with the same name is already here, you are asked
                    whether they are the same person first.
                </p>
                <div className="gen-list-label">New users will be created with:</div>
                <ul className="gen-list">
                    <li>Username: <b>Email Address</b></li>
                    <li>Role: <b>USER</b></li>
                    <li>Status: <b>Active</b></li>
                    <li>Password: <b>None yet</b>. Tell them to press “Forgot Password?” where they sign in, and set their own.</li>
                </ul>

                <div className="gen-actions">
                    <button
                        type="button"
                        className="gen-btn gen-btn--generate"
                        onClick={handleGenerate}
                        disabled={loading || importLoading || phase === 'reviewing'}
                    >
                        {loading ? 'Checking...' : 'Generate New Users'}
                    </button>
                </div>
            </div>

            {error && <div className="gen-alert gen-alert--error">{error}</div>}

            {phase === 'reviewing' && preview?.maybeSame.length > 0 && (
                <div className="gen-ask">
                    <span className="gen-result-title">{preview.maybeSame.length === 1 ? 'Is this the same person?' : 'Are these the same people?'}</span>
                    <p className="gen-desc">No account is made for anybody here until you answer.</p>
                    {preview.maybeSame.map(pair => (
                        <SamePersonCard key={`${pair.a.personId}-${pair.b.personId}`} pair={pair} onAnswered={handleAnswered} />
                    ))}
                </div>
            )}

            {phase === 'reviewing' && preview && (
                <div className="gen-card">
                    <div className="gen-result-head">
                        <span className="gen-result-title">Accounts to Create</span>
                        <span className="gen-result-summary">
                            {preview.toCreate.length} new{preview.toCreate.length > 0 && ' — review before confirming'}
                        </span>
                    </div>
                    <div className="gen-result-list">
                        {preview.toCreate.map(p => (
                            <div className="gen-result-row" key={p.personId}>
                                <span className="gen-result-name">{p.firstName} {p.lastName}</span>
                                <span className="gen-result-email">{p.email} · {p.season}</span>
                                <span className="gen-result-tag gen-result-tag--create">Will Create</span>
                            </div>
                        ))}
                    </div>
                    <div className="gen-confirm-row">
                        <button type="button" className="gen-btn gen-btn--cancel" onClick={handleCancelReview} disabled={resolving}>
                            Cancel
                        </button>
                        <button type="button" className="gen-btn gen-btn--generate" onClick={handleConfirmGenerate}
                            disabled={resolving || preview.toCreate.length === 0}>
                            {resolving ? 'Creating...' : `Create ${preview.toCreate.length} account${preview.toCreate.length === 1 ? '' : 's'}`}
                        </button>
                    </div>
                </div>
            )}

            {phase === 'done' && createdUsers.length > 0 && (
                <div className="gen-card">
                    <div className="gen-result-head">
                        <span className="gen-result-title">Accounts Created</span>
                        <span className="gen-result-summary">{createdUsers.length} new account{createdUsers.length === 1 ? '' : 's'}</span>
                    </div>
                    <div className="gen-result-list">
                        {createdUsers.map(user => (
                            <div className="gen-result-row" key={user.id}>
                                <span className="gen-result-name">{user.firstName} {user.lastName}</span>
                                <span className="gen-result-email">{user.email}</span>
                                <span className="gen-result-tag gen-result-tag--create">Created</span>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {phase === 'done' && ranEmpty && (
                <div className="gen-empty">Every player in a current season already has a user account — nothing to generate.</div>
            )}

            {selectedSeason && (
                <div className="gen-card">
                    <h3 className="gen-title">Goalies: {selectedSeason.name}</h3>
                    <p className="gen-desc">
                        Import the goalie report from DaySmart as it is. Full-time goalies are the ones the site
                        schedules. Subs only play when you pick them for a game. Changing somebody here doesn&rsquo;t touch games
                        they&rsquo;re already on. To work on another league, pick its season at the top of the page.
                    </p>
                    <div className="gen-actions">
                        <button type="button" className="gen-btn gen-btn--import" onClick={handleGoalieImportClick} disabled={importLoading}>
                            Import Goalies (CSV)
                        </button>
                        <button
                            type="button"
                            className="gen-btn gen-btn--cancel"
                            onClick={handleSyncRoster}
                            disabled={importLoading}
                            title="Adds goalies who were put on the Players page by hand, and last season’s goalies as subs. Nobody already on the list is changed."
                        >
                            Sync Goalie Roster
                        </button>
                        <input
                            type="file"
                            ref={fileInputRef}
                            style={{ display: 'none' }}
                            accept=".csv"
                            onChange={handleFileChange}
                        />
                    </div>
                    {importError && !showGoalieModal && <div className="gen-alert gen-alert--error">{importError}</div>}
                    {importSuccess && <div className="gen-alert gen-alert--success">{importSuccess}</div>}
                    <GoalieRoster seasonId={selectedSeason.id} updates={rosterUpdates} />
                </div>
            )}

            {/* Goalie Import Modal.
                Scoped gen-modal-* classnames, not the shared modal-overlay/modal-content pair:
                that pair is declared in five stylesheets, one of which paints it white, so this
                modal was landing dark-theme text on a white card. */}
            {showGoalieModal && (
                <div className="gen-modal-overlay" onClick={closeGoalieModal}>
                    <div className="gen-modal" onClick={(e) => e.stopPropagation()}>
                        <div className="gen-modal-head">
                            <h3 className="gen-modal-title">Goalies for {selectedSeason.name}</h3>
                            <button className="gen-modal-close" onClick={closeGoalieModal} aria-label="Close">×</button>
                        </div>
                        <div className="gen-modal-body">
                            <p className="gen-modal-note">
                                {goalieCandidates.length > 0 && (
                                    <>
                                        {goalieCandidates.length} goalie{goalieCandidates.length === 1 ? ' is' : 's are'} new
                                        to the league — assign each a skill rating.{' '}
                                    </>
                                )}
                                {goalieCarried.length > 0 && (
                                    <>
                                        {goalieCarried.length} returning goalie{goalieCarried.length === 1 ? '' : 's'} will
                                        join this season at the rating they already have.{' '}
                                    </>
                                )}
                                {goalieCandidates.length + goalieCarried.length > 0 && (
                                    <>The file doesn&rsquo;t say who only wants to sub, so everybody starts as full-time.</>
                                )}
                            </p>

                            {/* The one on the page is behind this window. */}
                            {importError && <div className="gen-alert gen-alert--error">{importError}</div>}

                            {goalieQuestions.length > 0 && (
                                <div className="gen-modal-section">
                                    <div className="gen-modal-section-head">Same name as somebody here — is it them?</div>
                                    {goalieQuestions.map(row => (
                                        <div className="gen-result-row gen-same-goalie" key={row.fileEmail}>
                                            <span className="gen-result-name">{goalieName(row.fileEmail)}</span>
                                            <span className="gen-result-email">
                                                Signed up as {row.fileEmail}. Here before as {row.knownEmail}
                                                {row.lastSeason && `, ${row.lastSeason}`}{row.skillRating != null && `, rated ${row.skillRating}`}.
                                            </span>
                                            <span className="gen-same-answers">
                                                <button type="button" className="gen-btn gen-btn--cancel" disabled={importLoading} onClick={() => goalieIsNew(row)}>Someone else</button>
                                                <button type="button" className="gen-btn gen-btn--generate" disabled={importLoading} onClick={() => goalieIsSame(row)}>Same person</button>
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            )}

                            {goalieCandidates.length > 0 && (
                                <div className="gen-modal-section">
                                    <div className="gen-modal-section-head">New to the league — set a rating</div>
                                    <div className="gen-modal-table-wrap">
                                        <table className="gen-modal-table">
                                            <thead>
                                                <tr>
                                                    <th>Name</th>
                                                    <th>Email</th>
                                                    <th>Phone</th>
                                                    <th>Rating (1-10)</th>
                                                    <th>This season</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {goalieCandidates.map((candidate, index) => (
                                                    <tr key={index}>
                                                        <td><b>{candidate.firstName} {candidate.lastName}</b></td>
                                                        <td>{candidate.email}</td>
                                                        <td>{candidate.phoneNumber}</td>
                                                        <td>
                                                            <input
                                                                type="number"
                                                                min="1"
                                                                max="10"
                                                                className="gen-skill-input"
                                                                value={candidate.skillRating}
                                                                onChange={(e) => handleSkillChange(index, e.target.value)}
                                                            />
                                                        </td>
                                                        <td>{goalieRole(candidate)}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            )}

                            {goalieCarried.length > 0 && (
                                <div className="gen-modal-section">
                                    <div className="gen-modal-section-head gen-modal-section-head--carry">
                                        Returning — rating carried forward, not re-rated
                                    </div>
                                    <div className="gen-modal-table-wrap">
                                        <table className="gen-modal-table">
                                            <thead>
                                                <tr>
                                                    <th>Name</th>
                                                    <th>Email</th>
                                                    <th>Phone</th>
                                                    <th>Rating</th>
                                                    <th>This season</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {goalieCarried.map((c, i) => (
                                                    <tr key={`carry-${i}`}>
                                                        <td><b>{c.goalie.firstName} {c.goalie.lastName}</b></td>
                                                        <td>{c.goalie.email}</td>
                                                        <td>{c.goalie.phoneNumber}</td>
                                                        <td>
                                                            <span className="gen-carried-rating">{c.skillRating}</span>
                                                            {c.needsAccount && (
                                                                <span className="gen-carried-note">+ new account</span>
                                                            )}
                                                            {c.subUntilNow && (
                                                                <span className="gen-carried-note">a sub until now</span>
                                                            )}
                                                        </td>
                                                        <td>{goalieRole(c.goalie)}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            )}

                            {goalieSkaters.length > 0 && (
                                <div className="gen-modal-section">
                                    <div className="gen-modal-section-head">Skating in this league too — added as {goalieSkaters.length === 1 ? 'a sub' : 'subs'}</div>
                                    <p className="gen-modal-note">
                                        They stay on their team, and only play in goal when you pick them for a game.
                                    </p>
                                    {goalieSkaters.map(s => (
                                        <div className="gen-result-row" key={s.goalie.email}>
                                            <span className="gen-result-name">{s.goalie.firstName} {s.goalie.lastName}</span>
                                            <span className="gen-result-email">
                                                {s.goalie.email}
                                                {s.needsAccount && <span className="gen-carried-note">+ new account</span>}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            )}

                            {goalieSkipped.length > 0 && (
                                <div className="gen-modal-skipped">
                                    <div className="gen-modal-skipped-head">
                                        {goalieSkipped.length} not imported
                                    </div>
                                    <ul className="gen-modal-skipped-list">
                                        {goalieSkipped.map((s, i) => (
                                            <li key={`skip-${i}`}>
                                                <span className="gen-modal-skipped-name">
                                                    {s.goalie.firstName} {s.goalie.lastName}
                                                </span>
                                                <span className="gen-modal-skipped-reason">
                                                    {s.reason}
                                                    {s.existingSkillRating != null && ` · rated ${s.existingSkillRating}`}
                                                </span>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            )}

                            <div className="gen-confirm-row">
                                <button className="gen-btn gen-btn--cancel" onClick={closeGoalieModal} disabled={importLoading}>
                                    Cancel
                                </button>
                                <button className="gen-btn gen-btn--import" onClick={handleConfirmImport}
                                    disabled={importLoading || goalieQuestions.length > 0}>
                                    {importLoading ? 'Importing...' : 'Confirm Import'}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default UserGenerationTab;
