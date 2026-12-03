import React, { useState, useEffect, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useTimezone } from '../contexts/TimezoneContext';
import { getArticles, getAllAuditLogs, getUsers, getUserLoginHistory, archiveArticle, deleteArticle } from '../services/api';
import { IMPORTED_ARTICLES } from '../data/importedArticles';
import { formatRdcDateTime } from '../utils/timeUtils';
import { getFullImageUrl, handleImageError } from '../utils/imageUtils';
import { 
  Activity, Users, FileText, Radio, PlayCircle, PlusCircle, 
  CheckCircle2, ShieldCheck, Search, Filter, Eye, Edit, 
  ExternalLink, Calendar, MapPin, Tag, UserCheck, RefreshCw,
  Tv, MessageSquare, ArrowRight, BookOpen, Share2, Globe, Check, AlertCircle, Landmark,
  Play, Video, Camera, Key, Archive, Trash2, History
} from 'lucide-react';
import { REGION_GROUPS } from '../data/regions';

const Dashboard = () => {
  const { user, token } = useAuth();
  const { timezone, currentDetails } = useTimezone();
  const navigate = useNavigate();
  const isSupervisor = user?.role === 'SUPERVISOR';
  const canManageArticles = user && ['EDITOR', 'ADMIN', 'SUPER_ADMIN'].includes(user.role);

  const [articles, setArticles] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [teamCount, setTeamCount] = useState(0);
  const [sessionCount, setSessionCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [selectedAuthor, setSelectedAuthor] = useState('ALL');
  const [selectedRegion, setSelectedRegion] = useState('ALL');
  const [selectedStatus, setSelectedStatus] = useState('ALL');
  const [socialSyncing, setSocialSyncing] = useState(false);
  const [socialSyncMsg, setSocialSyncMsg] = useState(null);

  const handleTriggerSocialSync = async () => {
    setSocialSyncing(true);
    setSocialSyncMsg(null);
    try {
      const res = await fetch('/api/contents/social-sync/pull-youtube', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json'
        }
      });
      const data = await res.json();
      setSocialSyncMsg({ type: 'success', text: data.message || "Passerelle interrogée avec succès." });
      fetchAllPublications();
    } catch (e) {
      setSocialSyncMsg({ type: 'error', text: "Erreur de connexion à la passerelle de synchronisation." });
    } finally {
      setSocialSyncing(false);
    }
  };

  // Chargement complet des articles (tous statuts : publiés, brouillons, soumis, archivés, supprimés) + audit & stats
  const fetchAllPublications = async () => {
    setLoading(true);
    try {
      const data = await getArticles(null, null, 'ALL', token);
      if (data && Array.isArray(data)) {
        setArticles(data);
      } else {
        setArticles(IMPORTED_ARTICLES);
      }
    } catch (err) {
      console.warn("Utilisation du registre des articles locaux (API hors ligne):", err);
      setArticles(IMPORTED_ARTICLES);
    } finally {
      setLoading(false);
    }

    if (user && ['EDITOR', 'ADMIN', 'SUPER_ADMIN', 'SUPERVISOR'].includes(user.role)) {
      getAllAuditLogs(token).then(logs => {
        if (Array.isArray(logs)) setAuditLogs(logs);
      }).catch(() => {});
    }
    if (user && ['ADMIN', 'SUPER_ADMIN', 'SUPERVISOR'].includes(user.role)) {
      getUsers(token).then(u => {
        if (Array.isArray(u)) setTeamCount(u.length);
      }).catch(() => {});
      getUserLoginHistory(token).then(s => {
        if (Array.isArray(s)) setSessionCount(s.length);
      }).catch(() => {});
    }
  };

  const handleArchiveArticle = async (art) => {
    if (!window.confirm(`Archiver l'article "${art.title}" ? Il restera visible dans le registre de supervision.`)) return;
    try {
      await archiveArticle(art.id, token);
      fetchAllPublications();
    } catch (err) {
      alert(err.message || "Erreur lors de l'archivage.");
    }
  };

  const handleSoftDeleteArticle = async (art) => {
    if (!window.confirm(`Déplacer "${art.title}" vers les articles supprimés ? Il restera consultable dans l'audit des fondateurs.`)) return;
    try {
      await deleteArticle(art.id, token);
      fetchAllPublications();
    } catch (err) {
      alert(err.message || "Erreur lors de la suppression.");
    }
  };

  useEffect(() => {
    fetchAllPublications();
  }, [token, user?.role]);

  // Liste dynamique et unique des auteurs/journalistes ayant publié
  const uniqueAuthors = useMemo(() => {
    const set = new Set();
    articles.forEach(a => {
      if (a.authorUsername) set.add(a.authorUsername);
    });
    return Array.from(set);
  }, [articles]);

  // Liste dynamique des catégories
  const uniqueCategories = useMemo(() => {
    const set = new Set();
    articles.forEach(a => {
      if (a.category) set.add(a.category);
    });
    return Array.from(set);
  }, [articles]);

  // Filtrage combiné en temps réel
  const filteredArticles = useMemo(() => {
    return articles.filter(art => {
      const matchSearch = searchQuery === '' || 
        art.title?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        art.summary?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        art.authorUsername?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        art.tags?.toLowerCase().includes(searchQuery.toLowerCase());

      const matchCategory = selectedCategory === 'ALL' || art.category === selectedCategory;
      const matchAuthor = selectedAuthor === 'ALL' || art.authorUsername === selectedAuthor;
      const matchRegion = selectedRegion === 'ALL' || 
        (art.region && (
          art.region.toLowerCase().includes(selectedRegion.toLowerCase()) || 
          selectedRegion.toLowerCase().includes(art.region.toLowerCase())
        ));
      const matchStatus = selectedStatus === 'ALL' || (art.status || 'PUBLISHED') === selectedStatus;

      return matchSearch && matchCategory && matchAuthor && matchRegion && matchStatus;
    });
  }, [articles, searchQuery, selectedCategory, selectedAuthor, selectedRegion, selectedStatus]);

  // Calcul des métriques globales
  const publishedCount = articles.filter(a => (a.status || 'PUBLISHED') === 'PUBLISHED').length;
  const draftCount = articles.filter(a => a.status === 'DRAFT' || a.status === 'SUBMITTED' || a.status === 'REVISION_REQUIRED').length;
  const archivedOrDeletedCount = articles.filter(a => a.status === 'ARCHIVED' || a.status === 'DELETED').length;

  const stats = [
    { 
      label: "Articles au Registre", 
      value: String(articles.length), 
      icon: <FileText size={22} />, 
      hint: `${publishedCount} publiés • ${draftCount} brouillons/attente • ${archivedOrDeletedCount} archivés/suppr.`,
      color: 'var(--primary)'
    },
    { 
      label: "Équipe & Journalistes", 
      value: String(teamCount || uniqueAuthors.length), 
      icon: <Users size={22} />, 
      hint: sessionCount > 0 ? `${sessionCount} sessions enregistrées` : `${uniqueAuthors.length} auteurs actifs`,
      color: '#10b981'
    },
    { 
      label: "Journal d'Audit Éditorial", 
      value: String(auditLogs.length), 
      icon: <History size={22} />, 
      hint: "Actions journalistes & admins tracées",
      color: '#f59e0b'
    },
    { 
      label: "Diffusion Direct TV", 
      value: "Opérationnel", 
      icon: <Radio size={22} />, 
      hint: "Canal 24/7 configuré",
      color: '#ef4444'
    }
  ];

  return (
    <div className="container animate-fade-in" style={styles.container}>
      {/* Header Administration */}
      {user?.role === 'SUPERVISOR' && (
        <div style={{
          background: 'linear-gradient(135deg, rgba(107, 79, 56, 0.25), rgba(216, 180, 254, 0.12))',
          border: '1px solid rgba(216, 180, 254, 0.35)',
          borderRadius: '12px',
          padding: '18px 22px',
          marginBottom: '24px',
          display: 'flex',
          alignItems: 'center',
          gap: '16px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '48px', height: '48px', borderRadius: '12px', background: 'rgba(216, 180, 254, 0.1)', border: '1px solid rgba(216, 180, 254, 0.25)' }}>
            <Landmark size={26} style={{ color: 'var(--primary)' }} />
          </div>
          <div>
            <div style={{ fontWeight: '700', fontSize: '1.1rem', color: 'var(--primary)' }}>
              Cockpit de Supervision & Direction Fondatrice (Mode Consultation & Audit)
            </div>
            <div style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
              Bienvenue aux Fondateurs et à la Direction Générale. Vous disposez d'un accès de contrôle en temps réel sur l'ensemble des flux d'information, des diffusions et de la régie, garantissant l'intégrité opérationnelle de la chaîne sans modifier le contenu opérationnel.
            </div>
          </div>
        </div>
      )}

      <div style={styles.header}>
        <div>
          <div style={styles.badgeRow}>
            <span style={styles.adminBadge}>
              <ShieldCheck size={14} /> {user?.role === 'SUPERVISOR' ? 'SUPERVISION GÉNÉRALE & DIRECTION' : 'PORTAIL D\'ADMINISTRATION & SUPERVISION'}
            </span>
            <span style={styles.tzBadge}>
              Fuseau : {currentDetails.shortBadge} ({currentDetails.key === 'KINSHASA' ? 'Kinshasa GMT+1' : 'Lubumbashi GMT+2'})
            </span>
          </div>
          <h1 style={styles.title}>
            {user?.role === 'SUPERVISOR' ? 'Cockpit de Supervision Direction' : 'Registre & Supervision des Publications'}
          </h1>
          <p style={styles.subtitle}>
            Connecté en tant que <strong style={{ color: 'var(--text-main)' }}>{user?.username}</strong> ({user?.role}) — Vue centrale de tous les articles, auteurs et diffusions multimédias.
          </p>
        </div>

        {/* Boutons d'actions rapides du panneau supérieur */}
        <div style={styles.actionButtonGroup}>
          {user?.role === 'SUPERVISOR' ? (
            <>
              <Link to="/admin/podcasts" className="btn btn-secondary" style={styles.actionBtn}>
                <PlayCircle size={16} /> Suivi Podcasts
              </Link>
              <Link to="/admin/lives" className="btn btn-secondary" style={styles.actionBtn}>
                <Radio size={16} /> Suivi Directs
              </Link>
              <Link to="/admin/ads" className="btn btn-secondary" style={styles.actionBtn}>
                <Activity size={16} /> Régie Publicitaire
              </Link>
            </>
          ) : (
            <>
              <Link to="/admin/journalist" className="btn btn-primary" style={styles.actionBtn}>
                <PlusCircle size={16} /> Rédiger un Article
              </Link>
              <Link to="/admin/editor" className="btn btn-secondary" style={styles.actionBtn}>
                <CheckCircle2 size={16} /> Relire & Valider
              </Link>
            </>
          )}
          <button onClick={fetchAllPublications} className="btn btn-secondary" style={styles.refreshBtn} title="Actualiser le registre">
            <RefreshCw size={15} />
          </button>
        </div>
      </div>

      {/* Raccourcis Modules Administration / Supervision */}
      <div style={styles.shortcutsGrid}>
        {!isSupervisor && (
          <Link to="/admin/journalist" className="glass-card" style={styles.shortcutCard}>
            <div style={{ ...styles.shortcutIcon, background: 'rgba(216, 180, 254, 0.12)', color: 'var(--primary)' }}>
              <Edit size={20} />
            </div>
            <div>
              <div style={styles.shortcutTitle}>Espace Journaliste</div>
              <div style={styles.shortcutDesc}>Rédiger de nouveaux articles & programmer des sorties</div>
            </div>
          </Link>
        )}

        <Link to="/admin/editor" className="glass-card" style={styles.shortcutCard}>
          <div style={{ ...styles.shortcutIcon, background: 'rgba(16, 185, 129, 0.12)', color: '#10b981' }}>
            <CheckCircle2 size={20} />
          </div>
          <div>
            <div style={styles.shortcutTitle}>{isSupervisor ? "Soumissions & Audit Légal" : "Espace Rédacteur en Chef"}</div>
            <div style={styles.shortcutDesc}>
              {isSupervisor ? "Consulter les articles soumis et l'historique d'audit (lecture seule)" : "Modérer, valider ou refuser les soumissions en attente"}
            </div>
          </div>
        </Link>

        <Link to="/admin/users" className="glass-card" style={styles.shortcutCard}>
          <div style={{ ...styles.shortcutIcon, background: 'rgba(168, 85, 247, 0.12)', color: '#a855f7' }}>
            <UserCheck size={20} />
          </div>
          <div>
            <div style={styles.shortcutTitle}>{isSupervisor ? "Comptes & Connexions Agents" : "Utilisateurs & Rôles"}</div>
            <div style={styles.shortcutDesc}>
              {isSupervisor ? "Consulter la liste des agents et le journal des connexions" : "Gérer les agents (Journalistes, Rédacteurs, Admins)"}
            </div>
          </div>
        </Link>

        <Link to="/admin/podcasts" className="glass-card" style={styles.shortcutCard}>
          <div style={{ ...styles.shortcutIcon, background: 'rgba(245, 158, 11, 0.12)', color: '#f59e0b' }}>
            <PlayCircle size={20} />
          </div>
          <div>
            <div style={styles.shortcutTitle}>{isSupervisor ? "Suivi des Podcasts" : "Gestion des Podcasts"}</div>
            <div style={styles.shortcutDesc}>
              {isSupervisor ? "Consulter les émissions et épisodes audio publiés" : "Uploader des épisodes et gérer les émissions audio"}
            </div>
          </div>
        </Link>

        <Link to="/admin/lives" className="glass-card" style={styles.shortcutCard}>
          <div style={{ ...styles.shortcutIcon, background: 'rgba(239, 68, 68, 0.12)', color: '#ef4444' }}>
            <Tv size={20} />
          </div>
          <div>
            <div style={styles.shortcutTitle}>{isSupervisor ? "Suivi des Directs TV" : "Gestion des Directs TV"}</div>
            <div style={styles.shortcutDesc}>
              {isSupervisor ? "Consulter les flux vidéo live et la grille programmée" : "Configurer les flux vidéo live et planifier la grille"}
            </div>
          </div>
        </Link>

        <Link to="/admin/comments" className="glass-card" style={styles.shortcutCard}>
          <div style={{ ...styles.shortcutIcon, background: 'rgba(14, 165, 233, 0.12)', color: '#0ea5e9' }}>
            <MessageSquare size={20} />
          </div>
          <div>
            <div style={styles.shortcutTitle}>{isSupervisor ? "Commentaires Signalés" : "Modération Commentaires"}</div>
            <div style={styles.shortcutDesc}>
              {isSupervisor ? "Consulter en lecture seule les commentaires signalés" : "Filtrer les messages et avis des téléspectateurs"}
            </div>
          </div>
        </Link>

        {isSupervisor && (
          <Link to="/admin/messages" className="glass-card" style={styles.shortcutCard}>
            <div style={{ ...styles.shortcutIcon, background: 'rgba(229, 169, 60, 0.14)', color: 'var(--primary)' }}>
              <MessageSquare size={20} />
            </div>
            <div>
              <div style={styles.shortcutTitle}>Remarques & Messagerie Équipe</div>
              <div style={styles.shortcutDesc}>Transmettre vos remarques ou demandes de corrections aux équipes</div>
            </div>
          </Link>
        )}
      </div>

      {/* KPI Cards */}
      <div style={styles.statsGrid}>
        {stats.map((s, i) => (
          <div key={i} className="glass-card" style={styles.statCard}>
            <div style={{ ...styles.statIcon, color: s.color }}>{s.icon}</div>
            <div style={{ flex: 1 }}>
              <div style={styles.statLabel}>{s.label}</div>
              <div style={styles.statValue}>{s.value}</div>
              <div style={styles.statHint}>{s.hint}</div>
            </div>
          </div>
        ))}
      </div>

      {/* PASSERELLE SYNCHRONISATION RÉSEAUX SOCIAUX */}
      <div className="glass-card" style={{
        padding: '20px 24px',
        marginBottom: '28px',
        borderRadius: '16px',
        background: 'rgba(255, 255, 255, 0.03)',
        border: '1px solid var(--border-color)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '16px', marginBottom: '16px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <RefreshCw size={20} style={{ color: 'var(--primary)' }} />
              <h2 style={{ fontSize: '1.2rem', fontWeight: '800', margin: 0, color: 'var(--text-main)' }}>
                Passerelle de Synchronisation Automatique des Réseaux Sociaux
              </h2>
              <span style={{
                backgroundColor: 'rgba(34, 197, 94, 0.15)',
                color: '#22c55e',
                border: '1px solid rgba(34, 197, 94, 0.3)',
                padding: '2px 8px',
                borderRadius: '10px',
                fontSize: '11px',
                fontWeight: '800'
              }}>
                PASSERELLE ACTIVE
              </span>
            </div>
            <p style={{ margin: '6px 0 0', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
              Ingère et publie automatiquement sur le site web dès qu'un post ou vidéo est mis en ligne sur nos canaux officiels.
            </p>
          </div>

          {!isSupervisor && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <button
                onClick={handleTriggerSocialSync}
                disabled={socialSyncing}
                className="btn btn-primary"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '8px 16px', fontSize: '13px' }}
              >
                <RefreshCw size={14} className={socialSyncing ? "pulse" : ""} />
                <span>{socialSyncing ? "Synchronisation en cours..." : "Synchroniser YouTube & Flux"}</span>
              </button>
            </div>
          )}
        </div>

        {socialSyncMsg && (
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '10px 14px',
            borderRadius: '8px',
            marginBottom: '16px',
            backgroundColor: socialSyncMsg.type === 'success' ? 'rgba(34, 197, 94, 0.12)' : 'rgba(239, 68, 68, 0.12)',
            border: `1px solid ${socialSyncMsg.type === 'success' ? 'rgba(34, 197, 94, 0.3)' : 'rgba(239, 68, 68, 0.3)'}`,
            color: socialSyncMsg.type === 'success' ? '#22c55e' : '#ef4444',
            fontSize: '13px'
          }}>
            {socialSyncMsg.type === 'success' ? <Check size={16} /> : <AlertCircle size={16} />}
            <span>{socialSyncMsg.text}</span>
          </div>
        )}

        <div className="social-sync-grid">
          <div className="social-sync-channel-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: '800', fontSize: '13px', color: '#ef4444' }}>
              <Play size={16} fill="#ef4444" />
              <span>YouTube Channel</span>
            </div>
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px', lineHeight: '1.4' }}>
              Importation vidéo automatique avec lecteur intégré
            </div>
            <div style={{ fontSize: '11px', color: '#10b981', marginTop: '8px', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span className="live-dot" /> Auto-polling 30 min & flux RSS actif
            </div>
          </div>

          <div className="social-sync-channel-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: '800', fontSize: '13px', color: '#38bdf8' }}>
              <Share2 size={16} />
              <span>Facebook Page</span>
            </div>
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px', lineHeight: '1.4' }}>
              Relai instantané vers le fil d'actualité web
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '8px' }}>
              Endpoint Webhook configuré
            </div>
          </div>

          <div className="social-sync-channel-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: '800', fontSize: '13px', color: '#f43f5e' }}>
              <Video size={16} />
              <span>TikTok Officiel</span>
            </div>
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px', lineHeight: '1.4' }}>
              Formats courts verticaux & synthèses vidéo
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '8px' }}>
              Formatage vertical optimisé
            </div>
          </div>

          <div className="social-sync-channel-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: '800', fontSize: '13px', color: '#ec4899' }}>
              <Camera size={16} />
              <span>Instagram Live Channel</span>
            </div>
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px', lineHeight: '1.4' }}>
              Photos de reportage & stories terrain
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '8px' }}>
              Galeries et légendes intégrées
            </div>
          </div>
        </div>

        {/* Paramètres techniques Webhooks (masqués en lecture seule) */}
        {!isSupervisor && (
          <details className="social-sync-details">
            <summary className="social-sync-summary">
              <Key size={14} style={{ color: 'var(--primary)' }} />
              <span>Paramètres Techniques & Clés d'Ingestion Webhook</span>
            </summary>
            <div className="social-sync-details-content">
              <div className="social-sync-kv-row">
                <span className="social-sync-kv-label">URL du Webhook d'ingestion :</span>
                <code className="social-sync-kv-value">https://lifechannelmedia.com/api/contents/social-sync</code>
              </div>
              <div className="social-sync-kv-row">
                <span className="social-sync-kv-label">Entête d'autorisation :</span>
                <code className="social-sync-kv-value">X-Social-Sync-Key (configurée sur le serveur)</code>
              </div>
            </div>
          </details>
        )}
      </div>

      {/* SECTION CENTRALE : Tableau de bord des publications */}
      <div className="glass-card" style={styles.tableCard}>
        <div style={styles.tableCardHeader}>
          <div>
            <h2 style={styles.tableCardTitle}>
              <FileText size={20} style={{ color: 'var(--primary)', marginRight: '8px' }} />
              Registre de Toutes les Publications ({filteredArticles.length})
            </h2>
            <p style={styles.tableCardSubtitle}>
              Retrouvez ici qui a publié quoi, avec l'auteur / journaliste, la date de diffusion et le statut.
            </p>
          </div>
        </div>

        {/* Barre de Recherche et Filtres */}
        <div className="dashboard-filter-panel glass-card">
          {/* Recherche textuelle */}
          <div className="dashboard-search-wrapper">
            <Search size={16} className="dashboard-search-icon" />
            <input
              type="text"
              placeholder="Rechercher par titre, auteur, résumé ou mot-clé..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="dashboard-search-input"
            />
          </div>

          {/* Filtres en grille responsive */}
          <div className="dashboard-filters-grid">
            {/* Filtre Auteur / Journaliste */}
            <div className="dashboard-filter-col">
              <label className="dashboard-filter-label">
                <UserCheck size={13} style={{ color: 'var(--primary)' }} /> Auteur / Journaliste
              </label>
              <select 
                value={selectedAuthor} 
                onChange={(e) => setSelectedAuthor(e.target.value)}
                className="form-input"
              >
                <option value="ALL">Tous les journalistes ({uniqueAuthors.length})</option>
                {uniqueAuthors.map(author => (
                  <option key={author} value={author}>{author}</option>
                ))}
              </select>
            </div>

            {/* Filtre Catégorie */}
            <div className="dashboard-filter-col">
              <label className="dashboard-filter-label">
                <Tag size={13} style={{ color: 'var(--primary)' }} /> Rubrique & Catégorie
              </label>
              <select 
                value={selectedCategory} 
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="form-input"
              >
                <option value="ALL">Toutes les rubriques</option>
                {uniqueCategories.map(cat => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </div>

            {/* Filtre Région */}
            <div className="dashboard-filter-col">
              <label className="dashboard-filter-label">
                <MapPin size={13} style={{ color: 'var(--primary)' }} /> Zone Géographique
              </label>
              <select 
                value={selectedRegion} 
                onChange={(e) => setSelectedRegion(e.target.value)}
                className="form-input"
              >
                <option value="ALL">Toutes les zones et régions</option>
                {REGION_GROUPS.map((grp) => (
                  <optgroup key={grp.group} label={grp.group}>
                    {grp.options.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>
            {/* Filtre Statut (Publiés, Brouillons, Soumis, Archivés, Supprimés) */}
            <div className="dashboard-filter-col">
              <label className="dashboard-filter-label">
                <Filter size={13} style={{ color: 'var(--primary)' }} /> Statut de Publication
              </label>
              <select
                value={selectedStatus}
                onChange={(e) => setSelectedStatus(e.target.value)}
                className="form-input"
              >
                <option value="ALL">Tous les statuts ({articles.length})</option>
                <option value="PUBLISHED">Publiés ({publishedCount})</option>
                <option value="DRAFT">Brouillons ({articles.filter(a => a.status === 'DRAFT').length})</option>
                <option value="SUBMITTED">Soumis / En attente ({articles.filter(a => a.status === 'SUBMITTED').length})</option>
                <option value="REVISION_REQUIRED">À corriger ({articles.filter(a => a.status === 'REVISION_REQUIRED').length})</option>
                <option value="ARCHIVED">Archivés ({articles.filter(a => a.status === 'ARCHIVED').length})</option>
                <option value="DELETED">Supprimés ({articles.filter(a => a.status === 'DELETED').length})</option>
              </select>
            </div>
          </div>

          {/* Bouton Reset */}
          {(searchQuery || selectedAuthor !== 'ALL' || selectedCategory !== 'ALL' || selectedRegion !== 'ALL' || selectedStatus !== 'ALL') && (
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '14px' }}>
              <button 
                onClick={() => {
                  setSearchQuery('');
                  setSelectedAuthor('ALL');
                  setSelectedCategory('ALL');
                  setSelectedRegion('ALL');
                  setSelectedStatus('ALL');
                }}
                className="btn btn-secondary"
                style={{ fontSize: '12px', padding: '6px 14px' }}
              >
                Réinitialiser les filtres
              </button>
            </div>
          )}
        </div>

        {/* Table des Publications */}
        {loading ? (
          <div style={styles.emptyContainer}>
            <Activity size={32} className="pulse-icon" style={{ color: 'var(--primary)' }} />
            <p style={{ marginTop: '12px', color: 'var(--text-muted)' }}>Chargement des publications...</p>
          </div>
        ) : filteredArticles.length === 0 ? (
          <div style={styles.emptyContainer}>
            <BookOpen size={40} style={{ color: 'var(--text-muted)', marginBottom: '12px' }} />
            <h3 style={{ fontSize: '16px', marginBottom: '6px' }}>Aucune publication trouvée</h3>
            <p style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
              Aucun article ne correspond aux filtres de recherche actuels.
            </p>
          </div>
        ) : (
          <div style={styles.tableResponsiveWrapper}>
            <table style={styles.table}>
              <thead>
                <tr style={styles.tableHeadRow}>
                  <th style={{ ...styles.th, width: '60px' }}>Visuel</th>
                  <th style={{ ...styles.th, minWidth: '280px' }}>Titre & Extrait</th>
                  <th style={{ ...styles.th, minWidth: '170px' }}>Auteur / Publié Par</th>
                  <th style={{ ...styles.th, minWidth: '130px' }}>Rubrique & Région</th>
                  <th style={{ ...styles.th, minWidth: '140px' }}>Date de Publication</th>
                  <th style={{ ...styles.th, width: '100px', textAlign: 'center' }}>Statut</th>
                  <th style={{ ...styles.th, width: '130px', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredArticles.map((art) => {
                  const status = art.status || 'PUBLISHED';
                  return (
                    <tr key={art.id} style={styles.tableBodyRow}>
                      {/* Image Miniature */}
                      <td style={styles.td}>
                        <div style={styles.thumbnailWrapper}>
                          <img
                            src={getFullImageUrl(art.mainImageUrl, art.category)}
                            alt={art.title}
                            style={styles.thumbnail}
                            onError={(e) => handleImageError(e, art.category)}
                          />
                        </div>
                      </td>

                      {/* Titre & Extrait */}
                      <td style={styles.td}>
                        <Link to={`/articles/${art.id}`} style={styles.articleTitleLink}>
                          {art.title}
                        </Link>
                        {art.summary && (
                          <div style={styles.articleExcerpt}>
                            {art.summary.length > 95 ? art.summary.substring(0, 95) + '...' : art.summary}
                          </div>
                        )}
                        {art.tags && (
                          <div style={styles.tagsRow}>
                            {art.tags.split(',').slice(0, 3).map((t, idx) => (
                              <span key={idx} style={styles.tagBadge}>#{t.trim()}</span>
                            ))}
                          </div>
                        )}
                      </td>

                      {/* Auteur / Journaliste */}
                      <td style={styles.td}>
                        <div style={styles.authorBadge}>
                          <UserCheck size={14} style={{ color: 'var(--primary)', flexShrink: 0 }} />
                          <span style={styles.authorName}>{art.authorUsername || 'Rédaction Life Channel'}</span>
                        </div>
                      </td>

                      {/* Rubrique & Région */}
                      <td style={styles.td}>
                        <div style={styles.metaBadges}>
                          <span style={styles.categoryBadge}>
                            <Tag size={11} style={{ marginRight: '4px' }} />
                            {art.category}
                          </span>
                          {art.region && (
                            <span style={styles.regionBadge}>
                              <MapPin size={11} style={{ marginRight: '4px' }} />
                              {art.region}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Date de Publication */}
                      <td style={styles.td}>
                        <div style={styles.dateCell}>
                          <div style={styles.dateMain}>
                            <Calendar size={12} style={{ marginRight: '5px' }} />
                            {formatRdcDateTime(art.publicationDate || art.createdAt, timezone)}
                          </div>
                        </div>
                      </td>

                      {/* Statut */}
                      <td style={{ ...styles.td, textAlign: 'center' }}>
                        {status === 'PUBLISHED' && (
                          <span style={styles.statusBadgePublished}>PUBLIÉ</span>
                        )}
                        {status === 'SUBMITTED' && (
                          <span style={styles.statusBadgeSubmitted}>EN ATTENTE</span>
                        )}
                        {status === 'DRAFT' && (
                          <span style={styles.statusBadgeDraft}>BROUILLON</span>
                        )}
                        {status === 'REVISION_REQUIRED' && (
                          <span style={{ ...styles.statusBadgeDraft, backgroundColor: 'rgba(245, 158, 11, 0.16)', color: '#f59e0b' }}>À CORRIGER</span>
                        )}
                        {status === 'ARCHIVED' && (
                          <span style={{ ...styles.statusBadgeDraft, backgroundColor: 'rgba(148, 163, 184, 0.18)', color: '#cbd5e1' }}>ARCHIVÉ</span>
                        )}
                        {status === 'DELETED' && (
                          <span style={{ ...styles.statusBadgeDraft, backgroundColor: 'rgba(239, 68, 68, 0.18)', color: '#f87171' }}>SUPPRIMÉ</span>
                        )}
                      </td>

                      {/* Actions */}
                      <td style={{ ...styles.td, textAlign: 'right' }}>
                        <div style={styles.actionsRow}>
                          <Link 
                            to={`/articles/${art.id}`} 
                            className="btn btn-secondary" 
                            style={styles.actionViewBtn}
                            title="Consulter l'article"
                          >
                            <Eye size={13} /> Lire
                          </Link>
                          {!isSupervisor && (
                            <Link 
                              to={`/admin/journalist?edit=${art.id}`} 
                              className="btn btn-secondary" 
                              style={styles.actionEditBtn}
                              title="Modifier cet article dans l'espace éditorial"
                            >
                              <Edit size={13} />
                            </Link>
                          )}
                          {canManageArticles && status !== 'ARCHIVED' && status !== 'DELETED' && (
                            <button
                              type="button"
                              onClick={() => handleArchiveArticle(art)}
                              className="btn btn-secondary"
                              style={styles.actionEditBtn}
                              title="Archiver cet article"
                            >
                              <Archive size={13} />
                            </button>
                          )}
                          {canManageArticles && status !== 'DELETED' && (
                            <button
                              type="button"
                              onClick={() => handleSoftDeleteArticle(art)}
                              className="btn btn-secondary"
                              style={{ ...styles.actionEditBtn, color: '#ef4444' }}
                              title="Supprimer (archivé dans l'audit)"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* JOURNAL D'AUDIT DES ACTIONS (JOURNALISTES & ADMINISTRATEURS) */}
      {(user && ['EDITOR', 'ADMIN', 'SUPER_ADMIN', 'SUPERVISOR'].includes(user.role)) && (
        <div className="glass-card" style={{ ...styles.tableCard, marginTop: '24px' }}>
          <div style={styles.tableCardHeader}>
            <div>
              <h2 style={styles.tableCardTitle}>
                <History size={20} style={{ color: 'var(--primary)', marginRight: '8px' }} />
                Journal d'Audit des Actions Éditoriales ({auditLogs.length})
              </h2>
              <p style={styles.tableCardSubtitle}>
                Historique inaltérable des créations, publications, modifications, relectures, archivages et suppressions effectués par les journalistes et administrateurs.
              </p>
            </div>
          </div>

          {auditLogs.length === 0 ? (
            <p style={{ color: 'var(--text-muted)', fontSize: '13px', padding: '16px 0' }}>
              Aucune action d'audit enregistrée pour le moment.
            </p>
          ) : (
            <div style={styles.tableResponsiveWrapper}>
              <table style={styles.table}>
                <thead>
                  <tr style={styles.tableHeadRow}>
                    <th style={styles.th}>Date & Heure</th>
                    <th style={styles.th}>Acteur (Journaliste / Admin)</th>
                    <th style={styles.th}>Action</th>
                    <th style={styles.th}>Article concerné</th>
                    <th style={styles.th}>Adresse IP</th>
                  </tr>
                </thead>
                <tbody>
                  {auditLogs.slice(0, 30).map((log) => (
                    <tr key={log.id} style={styles.tableBodyRow}>
                      <td style={styles.td}>
                        {formatRdcDateTime(log.timestamp, timezone)}
                      </td>
                      <td style={styles.td}>
                        <strong>{log.authorUsername || 'Système'}</strong>
                      </td>
                      <td style={styles.td}>
                        <span style={{
                          padding: '3px 8px',
                          borderRadius: '6px',
                          fontSize: '11px',
                          fontWeight: '700',
                          background: log.action === 'DELETE' ? 'rgba(239,68,68,0.16)' : log.action === 'ARCHIVE' ? 'rgba(148,163,184,0.18)' : 'rgba(229,169,60,0.14)',
                          color: log.action === 'DELETE' ? '#f87171' : log.action === 'ARCHIVE' ? '#cbd5e1' : 'var(--primary)'
                        }}>
                          {log.action}
                        </span>
                      </td>
                      <td style={styles.td}>
                        <Link to={`/articles/${log.articleId}`} style={{ color: 'var(--text-main)', fontWeight: '600', textDecoration: 'none' }}>
                          #{log.articleId} — {log.articleTitle || 'Article'}
                        </Link>
                        {log.rejectionReason && (
                          <div style={{ fontSize: '12px', color: '#f59e0b', marginTop: '3px' }}>
                            Motif : {log.rejectionReason}
                          </div>
                        )}
                      </td>
                      <td style={styles.td}>
                        <code style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{log.ipAddress || '-'}</code>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Raccourcis Direct & Podcasts rapides pour supervision */}
      <div style={styles.dualSection}>
        <div className="glass-card" style={styles.halfCard}>
          <div style={styles.halfCardHeader}>
            <Radio size={20} style={{ color: '#ef4444' }} />
            <div>
              <h3 style={styles.halfCardTitle}>Supervision Diffusion Direct (Live)</h3>
              <p style={styles.halfCardSubtitle}>Vérification du flux vidéo et de la programmation en direct</p>
            </div>
          </div>
          <p style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: '1.5', margin: '14px 0' }}>
            {isSupervisor
              ? "Consultez la programmation des directs TV et vérifiez les diffusions en cours en lecture seule."
              : "Le direct permet aux téléspectateurs de suivre les éditions spéciales de LIFE CHANNEL TV. Vous pouvez configurer l'URL du flux ou planifier les prochaines émissions."}
          </p>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <Link to="/admin/lives" className="btn btn-primary" style={{ fontSize: '12px', padding: '6px 14px' }}>
              {isSupervisor ? "Consulter la Grille Direct" : "Configurer le Direct"}
            </Link>
            <Link to="/live" className="btn btn-secondary" style={{ fontSize: '12px', padding: '6px 14px' }}>
              <ExternalLink size={13} /> Voir la page Direct
            </Link>
          </div>
        </div>

        <div className="glass-card" style={styles.halfCard}>
          <div style={styles.halfCardHeader}>
            <PlayCircle size={20} style={{ color: '#f59e0b' }} />
            <div>
              <h3 style={styles.halfCardTitle}>Supervision Podcasts & Émissions Audio</h3>
              <p style={styles.halfCardSubtitle}>Consultation des séries, chroniques et épisodes à la demande</p>
            </div>
          </div>
          <p style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: '1.5', margin: '14px 0' }}>
            {isSupervisor
              ? "Consultez l'ensemble des émissions et épisodes audio disponibles sur la plateforme en lecture seule."
              : "Les podcasts audio permettent aux auditeurs congolais d'écouter les émissions avec une faible consommation de données. Téléchargez de nouveaux fichiers MP3."}
          </p>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <Link to="/admin/podcasts" className="btn btn-primary" style={{ fontSize: '12px', padding: '6px 14px' }}>
              {isSupervisor ? "Consulter les Épisodes" : "Gérer les Épisodes"}
            </Link>
            <Link to="/podcasts" className="btn btn-secondary" style={{ fontSize: '12px', padding: '6px 14px' }}>
              <ExternalLink size={13} /> Voir les Podcasts
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};

const styles = {
  container: {
    padding: '30px 20px 80px',
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: '28px',
    borderBottom: '1px solid var(--border-color)',
    paddingBottom: '22px',
    flexWrap: 'wrap',
    gap: '18px',
  },
  badgeRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    marginBottom: '10px',
    flexWrap: 'wrap',
  },
  adminBadge: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    background: 'rgba(216, 180, 254, 0.15)',
    border: '1px solid rgba(216, 180, 254, 0.35)',
    color: 'var(--primary)',
    padding: '4px 14px',
    borderRadius: '9999px',
    fontSize: '11px',
    fontWeight: '800',
    letterSpacing: '0.08em',
    textTransform: 'uppercase',
  },
  tzBadge: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '4px',
    background: 'rgba(217, 119, 6, 0.12)',
    border: '1px solid rgba(217, 119, 6, 0.3)',
    color: '#f59e0b',
    padding: '4px 10px',
    borderRadius: '20px',
    fontSize: '11px',
    fontWeight: '600',
  },
  title: {
    fontSize: '26px',
    fontWeight: '800',
    marginBottom: '6px',
    color: 'var(--text-main)',
  },
  subtitle: {
    fontSize: '14px',
    color: 'var(--text-secondary)',
    lineHeight: '1.4',
  },
  actionButtonGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    flexWrap: 'wrap',
  },
  actionBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '8px',
    fontSize: '13px',
    fontWeight: '600',
    padding: '9px 18px',
    borderRadius: '8px',
  },
  refreshBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '38px',
    height: '38px',
    padding: 0,
    borderRadius: '8px',
  },
  shortcutsGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
    gap: '14px',
    marginBottom: '28px',
  },
  shortcutCard: {
    padding: '16px',
    display: 'flex',
    alignItems: 'center',
    gap: '14px',
    textDecoration: 'none',
    transition: 'all 0.2s ease',
    border: '1px solid var(--border-color)',
    borderRadius: '10px',
  },
  shortcutIcon: {
    width: '42px',
    height: '42px',
    borderRadius: '10px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  shortcutTitle: {
    fontSize: '14px',
    fontWeight: '700',
    color: 'var(--text-main)',
    marginBottom: '2px',
  },
  shortcutDesc: {
    fontSize: '11px',
    color: 'var(--text-secondary)',
    lineHeight: '1.3',
  },
  statsGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
    gap: '16px',
    marginBottom: '32px',
  },
  statCard: {
    padding: '18px 20px',
    display: 'flex',
    alignItems: 'center',
    gap: '16px',
  },
  statIcon: {
    width: '48px',
    height: '48px',
    borderRadius: '12px',
    background: 'rgba(255,255,255,0.03)',
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    border: '1px solid var(--border-color)',
    flexShrink: 0,
  },
  statLabel: {
    fontSize: '12px',
    color: 'var(--text-muted)',
    marginBottom: '4px',
    fontWeight: '600',
  },
  statValue: {
    fontSize: '22px',
    fontWeight: '800',
    color: 'var(--text-main)',
    lineHeight: '1.2',
  },
  statHint: {
    fontSize: '11px',
    color: 'var(--text-secondary)',
    marginTop: '3px',
  },
  tableCard: {
    padding: '24px',
    marginBottom: '32px',
  },
  tableCardHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: '20px',
    flexWrap: 'wrap',
    gap: '12px',
  },
  tableCardTitle: {
    fontSize: '20px',
    fontWeight: '800',
    display: 'flex',
    alignItems: 'center',
    marginBottom: '4px',
    color: 'var(--text-main)',
  },
  tableCardSubtitle: {
    fontSize: '13px',
    color: 'var(--text-secondary)',
  },
  filterBar: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    flexWrap: 'wrap',
    padding: '16px',
    background: 'rgba(255,255,255,0.02)',
    borderRadius: '10px',
    border: '1px solid var(--border-color)',
    marginBottom: '20px',
  },
  searchWrapper: {
    position: 'relative',
    flex: '1 1 240px',
  },
  searchIcon: {
    position: 'absolute',
    left: '12px',
    top: '50%',
    transform: 'translateY(-50%)',
    color: 'var(--text-muted)',
    pointerEvents: 'none',
  },
  searchInput: {
    width: '100%',
    padding: '9px 12px 9px 36px',
    borderRadius: '8px',
    background: 'rgba(0,0,0,0.3)',
    border: '1px solid var(--border-color)',
    color: '#fff',
    fontSize: '13px',
    outline: 'none',
  },
  filterGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
  },
  filterLabel: {
    fontSize: '12px',
    color: 'var(--text-muted)',
    fontWeight: '600',
    whiteSpace: 'nowrap',
  },
  selectInput: {
    padding: '8px 12px',
    borderRadius: '8px',
    background: 'rgba(0,0,0,0.3)',
    border: '1px solid var(--border-color)',
    color: '#fff',
    fontSize: '13px',
    outline: 'none',
    cursor: 'pointer',
  },
  resetFilterBtn: {
    background: 'none',
    border: '1px solid var(--border-color)',
    color: 'var(--text-secondary)',
    padding: '7px 12px',
    borderRadius: '6px',
    fontSize: '12px',
    cursor: 'pointer',
    transition: 'all 0.2s',
  },
  emptyContainer: {
    padding: '48px 20px',
    textAlign: 'center',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tableResponsiveWrapper: {
    width: '100%',
    overflowX: 'auto',
  },
  table: {
    width: '100%',
    borderCollapse: 'collapse',
    textAlign: 'left',
  },
  tableHeadRow: {
    borderBottom: '1px solid var(--border-color)',
    background: 'rgba(255,255,255,0.02)',
  },
  th: {
    padding: '12px 14px',
    fontSize: '12px',
    fontWeight: '700',
    color: 'var(--text-muted)',
    textTransform: 'uppercase',
    letterSpacing: '0.5px',
  },
  tableBodyRow: {
    borderBottom: '1px solid rgba(255,255,255,0.04)',
    transition: 'background-color 0.15s ease',
  },
  td: {
    padding: '14px 14px',
    verticalAlign: 'middle',
    fontSize: '13px',
  },
  thumbnailWrapper: {
    width: '56px',
    height: '42px',
    borderRadius: '6px',
    overflow: 'hidden',
    backgroundColor: 'rgba(20, 15, 13, 0.9)',
    border: '1px solid rgba(192, 192, 192, 0.16)',
    flexShrink: 0,
  },
  thumbnail: {
    width: '100%',
    height: '100%',
    objectFit: 'cover',
  },
  articleTitleLink: {
    color: 'var(--text-main)',
    fontWeight: '700',
    fontSize: '14px',
    textDecoration: 'none',
    display: 'block',
    marginBottom: '4px',
    lineHeight: '1.35',
  },
  articleExcerpt: {
    color: 'var(--text-secondary)',
    fontSize: '12px',
    lineHeight: '1.4',
    marginBottom: '6px',
  },
  tagsRow: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '4px',
  },
  tagBadge: {
    fontSize: '10px',
    color: 'var(--text-muted)',
    background: 'rgba(255,255,255,0.04)',
    padding: '2px 6px',
    borderRadius: '4px',
  },
  authorBadge: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    background: 'rgba(107, 79, 56, 0.18)',
    border: '1px solid rgba(192, 192, 192, 0.2)',
    padding: '5px 10px',
    borderRadius: '6px',
  },
  authorName: {
    fontWeight: '700',
    fontSize: '12px',
    color: 'var(--text-main)',
  },
  metaBadges: {
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
  },
  categoryBadge: {
    display: 'inline-flex',
    alignItems: 'center',
    fontSize: '11px',
    fontWeight: '700',
    color: 'var(--primary)',
    background: 'rgba(216, 180, 254, 0.1)',
    border: '1px solid rgba(216, 180, 254, 0.25)',
    padding: '2px 8px',
    borderRadius: '4px',
    width: 'fit-content',
  },
  regionBadge: {
    display: 'inline-flex',
    alignItems: 'center',
    fontSize: '11px',
    color: 'var(--text-secondary)',
    background: 'rgba(255,255,255,0.04)',
    padding: '2px 8px',
    borderRadius: '4px',
    width: 'fit-content',
  },
  dateCell: {
    display: 'flex',
    flexDirection: 'column',
  },
  dateMain: {
    display: 'flex',
    alignItems: 'center',
    fontSize: '12px',
    color: 'var(--text-secondary)',
    fontWeight: '500',
  },
  statusBadgePublished: {
    display: 'inline-block',
    fontSize: '11px',
    fontWeight: '800',
    color: '#10b981',
    background: 'rgba(16, 185, 129, 0.12)',
    border: '1px solid rgba(16, 185, 129, 0.3)',
    padding: '3px 8px',
    borderRadius: '12px',
    letterSpacing: '0.5px',
  },
  statusBadgeSubmitted: {
    display: 'inline-block',
    fontSize: '11px',
    fontWeight: '800',
    color: '#f59e0b',
    background: 'rgba(245, 158, 11, 0.12)',
    border: '1px solid rgba(245, 158, 11, 0.3)',
    padding: '3px 8px',
    borderRadius: '12px',
  },
  statusBadgeDraft: {
    display: 'inline-block',
    fontSize: '11px',
    fontWeight: '800',
    color: '#94a3b8',
    background: 'rgba(148, 163, 184, 0.12)',
    border: '1px solid rgba(148, 163, 184, 0.3)',
    padding: '3px 8px',
    borderRadius: '12px',
  },
  actionsRow: {
    display: 'flex',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: '6px',
  },
  actionViewBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '4px',
    fontSize: '11px',
    padding: '5px 10px',
    borderRadius: '6px',
  },
  actionEditBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '28px',
    height: '28px',
    padding: 0,
    borderRadius: '6px',
    color: 'var(--primary)',
  },
  dualSection: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
    gap: '20px',
  },
  halfCard: {
    padding: '22px',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'space-between',
  },
  halfCardHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
  },
  halfCardTitle: {
    fontSize: '16px',
    fontWeight: '700',
    color: 'var(--text-main)',
    marginBottom: '2px',
  },
  halfCardSubtitle: {
    fontSize: '12px',
    color: 'var(--text-muted)',
  },
};

export default Dashboard;
