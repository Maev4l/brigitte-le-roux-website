// What the user reads: the French name of every page, list and field.
export const PAGE_TITLES = {
  home: "Page d'accueil",
  bureau: 'Page Bureau',
  cv: 'Page CV',
  ateliers: 'Page Ateliers',
  livres: 'Page Livres',
  'livres/cigda': 'Page du livre « Combinatorial Inference in Geometric Data Analysis »',
  'livres/mca': 'Page du livre « Multiple Correspondence Analysis »',
  logiciels: 'Page Logiciels et données',
  publications: 'Page Publications',
  'publications/lesson-distinction': 'Page de la publication « Une leçon de la Distinction »',
  recherches: 'Page Recherches',
  these: 'Page Thèse et HDR',
  shared: 'Textes communs à tout le site',
  files: 'Fichiers',
};

// A page added later is named by its own title until it gets a name here.
export const pageTitle = (id, title) => PAGE_TITLES[id] ?? (title ? `Page « ${title} »` : `Page ${id}`);

// The same name where the sentence already says that it is a page.
export const pageName = (id, title) => pageTitle(id, title).replace(/^Page (?=[\p{Lu}«])/u, '');

// The names of the pages that use a file, as `usesOf` gives them.
export const pageNames = (pages = []) => pages.map(({ id, title }) => pageName(id, title));

export const LOCALE_LABELS = { fr: 'Français', en: 'Anglais' };
export const localeLabel = (locale) => LOCALE_LABELS[locale] ?? '';

export const FIELD_LABELS = {
  title: 'Titre de la page',
  description: 'Description pour les moteurs de recherche',
  keywords: 'Mots-clés',
  kicker: 'Surtitre',
  deck_html: "Texte d'introduction",
  'portrait.alt': 'Description de la photo',
  'tiles.affiliations.title': 'Titre du bloc Affiliations',
  'tiles.affiliations.body_html': 'Texte du bloc Affiliations',
  'tiles.affiliations.note': 'Adresse du bloc Affiliations',
  'tiles.methodes.title': 'Titre du bloc Méthodes',
  'tiles.nouveau.title': 'Titre du bloc Nouveau',
  'tiles.nouveau.book_title': 'Titre du livre du bloc Nouveau',
  'tiles.nouveau.book_href': 'Lien du livre du bloc Nouveau',
  'tiles.nouveau.book_meta': 'Précisions du livre du bloc Nouveau',
  translated_books_title: 'Titre de la section des livres traduits',
  book_chapters_title: 'Titre de la section des chapitres',
  data_sets_link_html: 'Lien vers les fichiers de données',
  technical_reports_title: 'Titre de la section des rapports techniques',
  communications_title: 'Titre de la section des communications',
  communications_international_title: 'Titre des communications internationales',
  communications_national_title: 'Titre des communications nationales',
};

// `added` and `removed` agree in gender with the thing they name.
export const LIST_LABELS = {
  books: { name: 'Livres', singular: 'Livre', added: 'Livre ajouté', removed: 'Livre supprimé' },
  translated_books: { name: 'Livres traduits', singular: 'Livre traduit', added: 'Livre traduit ajouté', removed: 'Livre traduit supprimé' },
  book_chapters: { name: 'Chapitres', singular: 'Chapitre', added: 'Chapitre ajouté', removed: 'Chapitre supprimé' },
  publications: { name: 'Publications', singular: 'Publication', added: 'Publication ajoutée', removed: 'Publication supprimée' },
  technical_reports: { name: 'Rapports techniques', singular: 'Rapport technique', added: 'Rapport technique ajouté', removed: 'Rapport technique supprimé' },
  communications_international: { name: 'Communications internationales', singular: 'Communication internationale', added: 'Communication internationale ajoutée', removed: 'Communication internationale supprimée' },
  communications_national: { name: 'Communications nationales', singular: 'Communication nationale', added: 'Communication nationale ajoutée', removed: 'Communication nationale supprimée' },
  methods: { name: 'Méthodes', singular: 'Méthode', added: 'Méthode ajoutée', removed: 'Méthode supprimée' },
};

export const ENTRY_FIELD_LABELS = {
  title: 'Titre',
  authors: 'Auteurs',
  year: 'Année',
  publisher: 'Éditeur',
  isbn: 'ISBN',
  page_slug: 'Page du livre',
  external: 'Lien externe',
  book_review_url: 'Lien vers une recension',
  reviews: 'Revues critiques',
  venue: 'Revue ou lieu',
  type: 'Type',
  pages: 'Pages',
  see_book_slug: 'Livre associé',
  see_book_label: 'Nom du livre associé',
  pdf: 'Fichier PDF',
  text_html: 'Texte',
  label: 'Intitulé',
  ab: 'Abréviation',
};

export const TYPE_LABELS = {
  article: 'Article',
  book: 'Livre',
  chapter: 'Chapitre',
  slides: 'Diaporama',
};

export const SHARED_LABELS = {
  'footer.affiliation': "Mention d'affiliation en bas de page",
  'site.description': 'Description du site',
  'site.keywords': 'Mots-clés du site',
  'jobTitle.fr': 'Fonction',
  'jobTitle.en': 'Fonction',
  'description.fr': 'Présentation',
  'description.en': 'Présentation',
  'knowsAbout.fr': 'Domaines de compétence',
  'knowsAbout.en': 'Domaines de compétence',
  affiliation: 'Affiliations',
  sameAs: 'Profils en ligne',
};
