import { Navigate, useParams } from 'react-router-dom';
import { useAuth } from '../../../contexts/AuthContext';
import { HowToTopic } from './HowToPage';
import { HOW_TO_TOPICS, canUseHowTo, isPublicHowTo } from './howToTopics';

/** /how-to/:topicId, the how-tos for everyone but admins and commissioners. No sign-in needed, so their link can go in an email. */
export default function PublicHowToPage() {
    const { user } = useAuth();
    const { topicId } = useParams();
    const topic = HOW_TO_TOPICS.find(t => isPublicHowTo(t) && t.id === topicId);

    if (!topic) return <Navigate to="/" replace />;
    return (
        <div className="obi-container obi-howto-page">
            <HowToTopic key={topic.id} topic={topic} canOpen={canUseHowTo(user, topic)} />
        </div>
    );
}
