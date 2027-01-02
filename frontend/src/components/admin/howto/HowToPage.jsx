import { useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../../contexts/AuthContext';
import { canOpenAdminTool } from '../../../utils/leagueSelection';
import { clock, howToPath, howToTopicsFor } from './howToTopics';
import './HowTo.css';

const FILES = import.meta.glob('../../../assets/how-to/*.{mp4,jpg,json}', { eager: true, import: 'default' });
const mediaFor = (id) => {
    const file = (type) => FILES[`../../../assets/how-to/${id}.${type}`];
    return { video: file('mp4'), cover: file('jpg'), ...file('json') };
};

/** `back` is where the list of how-tos is, for whoever can open it. */
export function HowToTopic({ topic, canOpen, back }) {
    const player = useRef(null);
    const { video, cover, seconds, steps } = mediaFor(topic.id);

    const playFrom = (at) => {
        const v = player.current;
        const start = () => { v.currentTime = at; };
        // Nothing is downloaded until somebody presses play, so the first jump has to wait for the video to open.
        if (v.readyState > 0) start();
        else v.addEventListener('loadedmetadata', start, { once: true });
        v.play().catch(() => { /* the browser wants its own play button pressed; the video is already at the step */ });
        v.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };

    return (
        <article className="obi-howto-topic">
            {back && <Link className="obi-howto-back" to={back}>← All how-tos</Link>}
            <header className="obi-howto-head">
                <div>
                    <h2>{topic.title}</h2>
                    <p>{topic.summary}</p>
                </div>
                {canOpen && <Link className="obi-howto-open" to={topic.path}>{topic.open}</Link>}
            </header>

            <div className="obi-howto-split">
                <div className="obi-howto-watch">
                    <video ref={player} src={video} poster={cover} controls playsInline preload="none" aria-label={`Video: ${topic.title}`} />
                    <p>{clock(seconds)} long, with sound. Everything it says is also written on the screen. The teams and players are made up.</p>
                </div>

                <div className="obi-howto-read">
                    <section>
                        <h3>Before you start</h3>
                        <ul>{topic.before.map(line => <li key={line}>{line}</li>)}</ul>
                    </section>
                    <ol className="obi-howto-steps">
                        {topic.steps.map((step, i) => (
                            <li key={step.name}>
                                <div className="obi-howto-step-head">
                                    <h3>{i + 1}. {step.name}</h3>
                                    <button type="button" className="obi-howto-jump" onClick={() => playFrom(steps[i].at)}
                                        aria-label={`Play the video from step ${i + 1}, ${step.name}`}>
                                        ▶ {clock(steps[i].at)}
                                    </button>
                                </div>
                                {step.text.map(line => <p key={line}>{line}</p>)}
                            </li>
                        ))}
                    </ol>
                </div>
            </div>
        </article>
    );
}

const GROUPS = [
    { audience: 'commissioner', title: 'For commissioners', intro: 'Pick what you want to do. Each one has a short video and the same steps in writing.' },
    { audience: 'everyone', title: 'For everyone', intro: 'Put its link in your welcome email. Anyone can watch it without signing in.' },
    { audience: 'gm', title: 'For GMs', intro: 'Open it, then send your GMs its link. They don’t need to sign in to watch.' },
    { audience: 'coordinator', title: 'For coordinators', intro: 'Open it, then send your coordinators its link. They don’t need to sign in to watch.' },
    { audience: 'admin', title: 'For site admins', intro: 'These are about tools only site admins can open. Commissioners don’t see them here.' },
];

/** Admin → How To: short videos and written steps. One topic at a time, each with its own address so tools can link to it. */
export default function HowToPage() {
    const { user } = useAuth();
    const [params] = useSearchParams();
    const topics = howToTopicsFor(user);
    const topic = topics.find(t => t.tool && t.id === params.get('topic'));

    if (topic) return <HowToTopic key={topic.id} topic={topic} canOpen={canOpenAdminTool(user, topic.tool)} back="/admin?tab=how-to" />;
    return (
        <div className="obi-howto">
            {GROUPS.filter(group => topics.some(t => t.audience === group.audience)).map(group => (
                <section key={group.audience}>
                    <h2>{group.title}</h2>
                    <p className="obi-howto-intro">{group.intro}</p>
                    <ul className="obi-howto-list">
                        {topics.filter(t => t.audience === group.audience).map(t => {
                            const { cover, seconds } = mediaFor(t.id);
                            return (
                                <li key={t.id}>
                                    <Link className="obi-howto-card" to={howToPath(t.id)}>
                                        <span className="obi-howto-cover"><img src={cover} alt="" loading="lazy" /><span>{clock(seconds)}</span></span>
                                        <strong>{t.title}</strong>
                                        <span className="obi-howto-about">{t.summary}</span>
                                    </Link>
                                </li>
                            );
                        })}
                    </ul>
                </section>
            ))}
        </div>
    );
}
