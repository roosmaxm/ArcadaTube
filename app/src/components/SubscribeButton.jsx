import { useI18n } from '../i18n.jsx';
import { toggleSubscription, useSubscriptions } from '../storage.js';
import { CheckIcon, PlusIcon } from './icons.jsx';

/*
 * Prenumerera på en kurs, som på en videoplattform: kursen läggs till under
 * "My courses" i sidomenyn. Knappen följer samma mönster som Save på videosidan:
 * aria-pressed för läget och ett meddelande i sidans statusrad (onToggle).
 * Kursens namn finns som dold text, så att knapparna i en lista går att skilja åt.
 */
export default function SubscribeButton({ course, onToggle }) {
  const { t } = useI18n();
  const on = useSubscriptions().includes(course.id);

  function toggle() {
    const now = toggleSubscription(course.id);
    onToggle?.(t(now ? 'course.subscribedNotice' : 'course.unsubscribedNotice', { name: course.name }));
  }

  return (
    <button type="button" className="pill subscribe" aria-pressed={on} onClick={toggle}>
      {on ? <CheckIcon /> : <PlusIcon />}
      <span>{t(on ? 'course.subscribed' : 'course.subscribe')}</span>
      <span className="sr-only">: {course.name}</span>
    </button>
  );
}
