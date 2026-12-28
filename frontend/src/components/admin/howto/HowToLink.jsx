import { howToPath } from './howToTopics';
import './HowTo.css';

/** Opens a tool's how-to in a new tab, so nothing half-finished on the page is lost. */
export default function HowToLink({ topic, className = '' }) {
    return (
        <a className={`obi-howto-link ${className}`} href={howToPath(topic)} target="_blank" rel="noopener noreferrer">
            How does this work?
        </a>
    );
}
