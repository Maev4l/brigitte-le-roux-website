export const SITE_URL = 'https://brigitte-le-roux.com/'

export const Header = ({ onSignOut }) => (
  <header className="top">
    <div className="name">Mettre à jour mon site</div>
    {onSignOut && (
      <nav aria-label="Navigation">
        <a href={SITE_URL} target="_blank" rel="noopener">Voir le site</a>
        <button type="button" className="link" onClick={onSignOut}>Se déconnecter</button>
      </nav>
    )}
  </header>
)
