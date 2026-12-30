import { Navigate, useParams } from 'react-router-dom';
import { useAuth } from '../../../contexts/AuthContext';
import { HowToTopic } from './HowToPage';
import { HOW_TO_TOPICS } from './howToTopics';

/** /how-to/:topicId, the how-tos for GMs. No sign-in needed, so a commissioner can send a new GM the link. */
export default function GmHowToPage() {
    const { user } = useAuth();
    const { topicId } = useParams();
    const topic = HOW_TO_TOPICS.find(t => t.audience === 'gm' && t.id === topicId);

    if (!topic) return <Navigate to="/" replace />;
    return (
        <div className="obi-container obi-howto-page">
            <HowToTopic key={topic.id} topic={topic} canOpen={!!user} />
        </div>
    );
}
