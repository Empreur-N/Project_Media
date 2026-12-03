import React, { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { getAllLives, scheduleLive, updateLiveStatus, deleteLive } from '../services/api';
import { Radio, Plus, Calendar, Clock, CheckCircle, AlertCircle, Play, Square, X, Trash2 } from 'lucide-react';

const ManageLives = () => {
  const { user, token } = useAuth();
  const { showToast } = useToast();

  const canManage = user && ['JOURNALIST', 'EDITOR', 'ADMIN', 'SUPER_ADMIN'].includes(user.role);
  const isSupervisor = user?.role === 'SUPERVISOR';

  const [lives, setLives] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [showForm, setShowForm] = useState(Boolean(canManage));
  const [message, setMessage] = useState({ text: '', type: '' });

  // Form fields
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [streamUrl, setStreamUrl] = useState('');
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [launchMode, setLaunchMode] = useState('UPCOMING'); // 'UPCOMING' | 'LIVE'

  const fetchLives = async () => {
    setLoading(true);
    try {
      const data = await getAllLives();
      setLives(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLives();
  }, []);

  const showMessage = (text, type = 'success') => {
    setMessage({ text, type });
    if (showToast) {
      showToast(text, type === 'error' ? 'error' : 'success');
    }
    if (type === 'error') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    setTimeout(() => setMessage({ text: '', type: '' }), 6000);
  };

  const handleSchedule = async (e) => {
    e.preventDefault();
    if (submitting) return;

    const cleanTitle = title.trim();
    const cleanUrl = streamUrl.trim();
    const cleanDesc = description.trim();

    if (!cleanTitle) {
      showMessage("Veuillez saisir le titre du direct.", "error");
      return;
    }
    if (!cleanUrl || (!cleanUrl.startsWith('http://') && !cleanUrl.startsWith('https://'))) {
      showMessage("Veuillez renseigner un lien de flux valide (commençant par https://...).", "error");
      return;
    }
    if (launchMode === 'UPCOMING' && !startTime) {
      showMessage("Veuillez choisir la date et l'heure de début du direct programmé.", "error");
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        title: cleanTitle,
        description: cleanDesc || "Émission en direct sur LIFE CHANNEL TV.",
        streamUrl: cleanUrl,
        startTime: startTime || null,
        endTime: endTime || null,
        status: launchMode
      };

      await scheduleLive(payload, token);
      showMessage(
        launchMode === 'LIVE'
          ? "La diffusion en direct est maintenant EN LIGNE !"
          : "La diffusion en direct a été planifiée avec succès !"
      );

      setTitle('');
      setDescription('');
      setStreamUrl('');
      setStartTime('');
      setEndTime('');
      setLaunchMode('UPCOMING');
      setShowForm(false);
      fetchLives();
    } catch (error) {
      showMessage(error.message || "Erreur lors de l'enregistrement du direct.", 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (id, currentStatus) => {
    try {
      const nextStatus = currentStatus === 'UPCOMING' ? 'LIVE' : 'ENDED';
      await updateLiveStatus(id, nextStatus, token);
      showMessage(
        nextStatus === 'LIVE'
          ? "Le direct a démarré et est diffusé sur le portail !"
          : "La diffusion en direct a été clôturée."
      );
      fetchLives();
    } catch (error) {
      showMessage(error.message, 'error');
    }
  };

  const handleDeleteLive = async (id) => {
    if (!window.confirm("Voulez-vous vraiment supprimer ce programme de la grille ?")) {
      return;
    }
    try {
      await deleteLive(id, token);
      showMessage("Programme supprimé avec succès.");
      fetchLives();
    } catch (error) {
      showMessage(error.message, 'error');
    }
  };

  const getStatusBadge = (status) => {
    switch (status) {
      case 'LIVE':
        return <span style={{ ...styles.badge, backgroundColor: 'rgba(239, 68, 68, 0.15)', color: 'var(--error)', border: '1px solid rgba(239,68,68,0.3)' }}><Radio size={12} className="pulse" /> EN DIRECT</span>;
      case 'UPCOMING':
        return <span style={{ ...styles.badge, backgroundColor: 'rgba(59, 130, 246, 0.15)', color: '#3b82f6', border: '1px solid rgba(59,130,246,0.3)' }}><Calendar size={12} /> PROGRAMMÉ</span>;
      case 'ENDED':
        return <span style={{ ...styles.badge, backgroundColor: 'rgba(156, 163, 175, 0.15)', color: '#9ca3af', border: '1px solid rgba(156,163,175,0.3)' }}><Square size={12} /> TERMINÉ</span>;
      default:
        return null;
    }
  };

  return (
    <div className="container animate-fade-in admin-page-container">
      <div className="admin-page-header">
        <div>
          <h1 style={styles.title}>{isSupervisor ? "Suivi des Directs TV & Radio (Lecture seule)" : "Gestion des Directs TV & Radio"}</h1>
          <p style={styles.subtitle}>
            {isSupervisor
              ? "Consultation en temps réel de la grille des directs programmés, en cours et terminés."
              : "Planifiez une diffusion à l'avance ou démarrez immédiatement un flux en direct sur LIFE CHANNEL"}
          </p>
        </div>
        {canManage && (
          <button 
            type="button"
            onClick={() => setShowForm(!showForm)} 
            className={`btn ${showForm ? "btn-secondary" : "btn-primary"}`}
            style={styles.addBtn}
          >
            {showForm ? <X size={18} /> : <Plus size={18} />} 
            <span>{showForm ? "Fermer le formulaire" : "Programmer un Direct"}</span>
          </button>
        )}
      </div>

      {/* Messages d'alerte */}
      {message.text && (
        <div style={{
          ...styles.alert,
          backgroundColor: message.type === 'error' ? 'rgba(239, 68, 68, 0.1)' : 'rgba(16, 185, 129, 0.1)',
          borderColor: message.type === 'error' ? 'rgba(239, 68, 68, 0.25)' : 'rgba(16, 185, 129, 0.25)',
          color: message.type === 'error' ? 'var(--error)' : 'var(--accent)'
        }}>
          {message.type === 'error' ? <AlertCircle size={18} /> : <CheckCircle size={18} />}
          <span>{message.text}</span>
        </div>
      )}

      {/* Formulaire de planification ou lancement direct */}
      {showForm && canManage && (
        <form onSubmit={handleSchedule} noValidate className="glass-card admin-form-card">
          <h3 style={styles.formTitle}>Programmer ou Lancer un Direct</h3>

          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '20px' }}>
            <button
              type="button"
              onClick={() => setLaunchMode('UPCOMING')}
              className={`btn ${launchMode === 'UPCOMING' ? 'btn-primary' : 'btn-secondary'}`}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '13px', minHeight: '42px' }}
            >
              <Calendar size={15} /> Programmer pour plus tard
            </button>
            <button
              type="button"
              onClick={() => setLaunchMode('LIVE')}
              className={`btn ${launchMode === 'LIVE' ? 'btn-primary' : 'btn-secondary'}`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                fontSize: '13px',
                minHeight: '42px',
                background: launchMode === 'LIVE' ? '#dc2626' : undefined,
                borderColor: launchMode === 'LIVE' ? '#ef4444' : undefined,
                color: launchMode === 'LIVE' ? '#ffffff' : undefined
              }}
            >
              <Radio size={15} /> Démarrer immédiatement en Direct
            </button>
          </div>
          
          <div className="admin-form-grid">
            <div className="form-group">
              <label className="form-label">Titre du direct *</label>
              <input
                type="text"
                className="form-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex: Journal Télévisé 20h - Kinshasa"
              />
            </div>

            <div className="form-group">
              <label className="form-label">Lien du flux (YouTube Live, Facebook, HLS .m3u8) *</label>
              <input
                type="url"
                className="form-input"
                value={streamUrl}
                onChange={(e) => setStreamUrl(e.target.value)}
                placeholder="Ex: https://www.youtube.com/watch?v=..."
              />
            </div>

            <div className="form-group admin-col-full">
              <label className="form-label">Description du programme</label>
              <textarea
                className="form-input"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Présentez les thèmes qui seront abordés lors de la diffusion..."
                rows="3"
              />
            </div>

            <div className="form-group">
              <label className="form-label">
                Date & Heure de début {launchMode === 'UPCOMING' ? '*' : '(Optionnel — maintenant par défaut)'}
              </label>
              <input
                type="datetime-local"
                className="form-input"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
              />
            </div>

            <div className="form-group">
              <label className="form-label">Date & Heure de fin prévue (Optionnel)</label>
              <input
                type="datetime-local"
                className="form-input"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
              />
            </div>
          </div>

          <button 
            type="submit" 
            disabled={submitting}
            className="btn btn-primary admin-submit-btn"
            style={{ minHeight: '44px', touchAction: 'manipulation', display: 'inline-flex', alignItems: 'center', gap: '8px' }}
          >
            <Radio size={16} />
            <span>
              {submitting
                ? "Enregistrement en cours..."
                : (launchMode === 'LIVE' ? "Lancer le Direct maintenant" : "Enregistrer le programme")}
            </span>
          </button>
        </form>
      )}

      {/* Liste des directs existants */}
      <div className="glass-card" style={styles.listCard}>
        <h3 style={styles.listTitle}>Grille des Programmes ({lives.length})</h3>

        {loading ? (
          <p style={{ color: 'var(--text-muted)' }}>Chargement de la grille...</p>
        ) : lives.length === 0 ? (
          <p style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>Aucune diffusion planifiée pour le moment.</p>
        ) : (
          <div style={styles.tableWrapper}>
            <table style={styles.table}>
              <thead>
                <tr>
                  <th style={styles.th}>Statut</th>
                  <th style={styles.th}>Programme</th>
                  <th style={styles.th}>Début prévu</th>
                  <th style={styles.th}>Lien du flux</th>
                  <th style={{ ...styles.th, textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {lives.map((l) => (
                  <tr key={l.id} style={styles.tr}>
                    <td style={styles.td}>{getStatusBadge(l.status)}</td>
                    <td style={styles.td}>
                      <span style={{ fontWeight: '700', color: 'var(--text-main)' }}>{l.title}</span>
                      <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>{l.description}</p>
                    </td>
                    <td style={styles.td}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <Clock size={13} style={{ color: 'var(--primary)' }} />
                        {l.startTime ? new Date(l.startTime).toLocaleString('fr-FR') : 'Immédiat'}
                      </div>
                    </td>
                    <td style={{ ...styles.td, fontSize: '12px', color: 'var(--text-muted)', maxWidth: '220px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {l.streamUrl}
                    </td>
                    <td style={{ ...styles.td, textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        {l.status === 'UPCOMING' && (
                          <button 
                            type="button"
                            onClick={() => handleToggleStatus(l.id, l.status)}
                            className="btn btn-secondary"
                            style={{ ...styles.actionBtn, color: 'var(--error)', borderColor: 'rgba(239, 68, 68, 0.3)' }}
                          >
                            <Play size={12} fill="currentColor" /> Démarrer le live
                          </button>
                        )}
                        {l.status === 'LIVE' && (
                          <button 
                            type="button"
                            onClick={() => handleToggleStatus(l.id, l.status)}
                            className="btn btn-secondary"
                            style={{ ...styles.actionBtn, color: 'var(--text-muted)', borderColor: 'var(--border-color)' }}
                          >
                            <Square size={12} fill="currentColor" /> Clôturer
                          </button>
                        )}
                        {l.status === 'ENDED' && (
                          <span style={{ fontSize: '12px', color: 'var(--text-muted)', fontStyle: 'italic' }}>Diffusé</span>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteLive(l.id)}
                          className="btn btn-secondary"
                          style={{ ...styles.actionBtn, color: '#ef4444', borderColor: 'rgba(239,68,68,0.2)' }}
                          title="Supprimer"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

const styles = {
  title: {
    fontSize: '28px',
    marginBottom: '6px',
  },
  subtitle: {
    fontSize: '14px',
    color: 'var(--text-muted)',
  },
  addBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    padding: '10px 20px',
  },
  alert: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    border: '1px solid',
    padding: '12px 16px',
    borderRadius: '8px',
    marginBottom: '20px',
    fontSize: '14px',
  },
  formTitle: {
    fontSize: '18px',
    marginBottom: '18px',
  },
  listCard: {
    padding: '30px',
  },
  listTitle: {
    fontSize: '18px',
    marginBottom: '20px',
  },
  tableWrapper: {
    overflowX: 'auto',
  },
  table: {
    width: '100%',
    borderCollapse: 'collapse',
    fontSize: '14px',
  },
  th: {
    textAlign: 'left',
    padding: '12px 16px',
    borderBottom: '2px solid var(--border-color)',
    color: 'var(--text-secondary)',
    fontWeight: '700',
  },
  tr: {
    borderBottom: '1px solid rgba(255,255,255,0.04)',
  },
  td: {
    padding: '14px 16px',
    color: 'var(--text-secondary)',
    verticalAlign: 'middle',
  },
  badge: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    padding: '4px 8px',
    borderRadius: '4px',
    fontSize: '11px',
    fontWeight: '700',
  },
  actionBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '5px',
    padding: '6px 10px',
    fontSize: '12px',
    borderRadius: '6px',
  }
};

export default ManageLives;
