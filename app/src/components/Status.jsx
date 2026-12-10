import { Link } from 'react-router-dom';
import { useI18n } from '../i18n.jsx';

export function Loading() {
  const { t } = useI18n();
  return <p className="status-msg" role="status">{t('loading')}</p>;
}

export function ErrorBox() {
  const { t } = useI18n();
  return <p className="status-msg card" role="alert">{t('error')}</p>;
}

export function NotFound() {
  const { t } = useI18n();
  return (
    <div className="card status-msg">
      <h1>{t('notFound')}</h1>
      <p><Link to="/">{t('notFound.link')}</Link></p>
    </div>
  );
}
