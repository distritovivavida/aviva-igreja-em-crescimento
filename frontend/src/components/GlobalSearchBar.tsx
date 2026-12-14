import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Building2, Hammer, LayoutGrid, MessageSquare, Search, Target, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../lib/api';

interface SearchResponse {
  query: string;
  indicators: Array<{ id: string; name: string; pillarCode: string; pillarName: string }>;
  actions: Array<{
    id: string;
    title: string;
    status: string;
    startDate: string | null;
    indicatorId: string;
    indicatorName: string;
    pillarCode: string;
    yearIndex: number;
  }>;
  churches: Array<{ id: string; name: string; city: string; type: string }>;
  projects: Array<{
    id: string;
    name: string;
    city: string;
    indicatorId: string;
    pillarCode: string;
    yearIndex: number;
  }>;
  conversations: Array<{ id: string; title: string; targetType: string }>;
}

export function GlobalSearchBar() {
  const [term, setTerm] = useState('');
  const [debounced, setDebounced] = useState('');
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(term.trim()), 240);
    return () => window.clearTimeout(timer);
  }, [term]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const searchQuery = useQuery({
    queryKey: ['global-search', debounced],
    enabled: debounced.length >= 2,
    queryFn: () =>
      apiRequest<SearchResponse>(`/api/search?q=${encodeURIComponent(debounced)}`),
  });

  const data = searchQuery.data;
  const totalResults = data
    ? data.indicators.length +
      data.actions.length +
      data.churches.length +
      data.projects.length +
      data.conversations.length
    : 0;

  function closeAndClear() {
    setOpen(false);
    setTerm('');
  }

  return (
    <div ref={wrapRef} style={{ position: 'relative', flex: '1 1 220px', maxWidth: 380 }}>
      <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
        <Search
          size={16}
          aria-hidden="true"
          style={{
            position: 'absolute',
            left: 11,
            color: 'var(--text-secondary)',
            pointerEvents: 'none',
          }}
        />
        <input
          type="search"
          className="input"
          value={term}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setTerm(e.target.value);
            setOpen(true);
          }}
          placeholder="Buscar ações, itens, igrejas..."
          aria-label="Busca global no distrito"
          style={{ paddingLeft: 34, paddingRight: term ? 30 : 12, height: 38, fontSize: '0.88rem' }}
        />
        {term && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setTerm('')}
            aria-label="Limpar busca"
            style={{ position: 'absolute', right: 4, padding: 4 }}
          >
            <X size={14} />
          </button>
        )}
      </div>

      {open && debounced.length >= 2 && (
        <div
          className="card stack-md"
          role="region"
          aria-label="Resultados da busca global"
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            left: 0,
            right: 0,
            minWidth: 300,
            maxHeight: 420,
            overflowY: 'auto',
            zIndex: 60,
            boxShadow: '0 14px 36px rgba(15, 23, 32, 0.18)',
            padding: 12,
            gap: 10,
          }}
        >
          {searchQuery.isLoading ? (
            <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)' }}>Buscando...</p>
          ) : totalResults === 0 ? (
            <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
              Nenhum resultado encontrado para &ldquo;{debounced}&rdquo;.
            </p>
          ) : (
            <>
              {data!.indicators.length > 0 && (
                <div className="stack-md" style={{ gap: 4 }}>
                  <strong style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                    INDICADORES / ITENS
                  </strong>
                  {data!.indicators.map((ind) => (
                    <Link
                      key={ind.id}
                      to={`/indicadores/${ind.pillarCode}/${ind.id}/ano/1`}
                      className="sidebar-link"
                      onClick={closeAndClear}
                      style={{ padding: '6px 8px', fontSize: '0.86rem' }}
                    >
                      <LayoutGrid size={15} />
                      <span>
                        {ind.name} <small style={{ opacity: 0.7 }}>({ind.pillarName})</small>
                      </span>
                    </Link>
                  ))}
                </div>
              )}

              {data!.actions.length > 0 && (
                <div className="stack-md" style={{ gap: 4 }}>
                  <strong style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                    AÇÕES
                  </strong>
                  {data!.actions.map((a) => (
                    <Link
                      key={a.id}
                      to={`/indicadores/${a.pillarCode}/${a.indicatorId}/ano/${a.yearIndex}`}
                      className="sidebar-link"
                      onClick={closeAndClear}
                      style={{ padding: '6px 8px', fontSize: '0.86rem' }}
                    >
                      <Target size={15} />
                      <span>
                        {a.title}{' '}
                        <small style={{ opacity: 0.7 }}>
                          ({a.indicatorName} • Ano {a.yearIndex})
                        </small>
                      </span>
                    </Link>
                  ))}
                </div>
              )}

              {data!.churches.length > 0 && (
                <div className="stack-md" style={{ gap: 4 }}>
                  <strong style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                    IGREJAS E GRUPOS
                  </strong>
                  {data!.churches.map((ch) => (
                    <Link
                      key={ch.id}
                      to="/igrejas"
                      className="sidebar-link"
                      onClick={closeAndClear}
                      style={{ padding: '6px 8px', fontSize: '0.86rem' }}
                    >
                      <Building2 size={15} />
                      <span>
                        {ch.name} <small style={{ opacity: 0.7 }}>({ch.city})</small>
                      </span>
                    </Link>
                  ))}
                </div>
              )}

              {data!.projects.length > 0 && (
                <div className="stack-md" style={{ gap: 4 }}>
                  <strong style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                    OBRAS
                  </strong>
                  {data!.projects.map((p) => (
                    <Link
                      key={p.id}
                      to={`/indicadores/${p.pillarCode}/${p.indicatorId}/ano/${p.yearIndex}`}
                      className="sidebar-link"
                      onClick={closeAndClear}
                      style={{ padding: '6px 8px', fontSize: '0.86rem' }}
                    >
                      <Hammer size={15} />
                      <span>
                        {p.name} <small style={{ opacity: 0.7 }}>({p.city})</small>
                      </span>
                    </Link>
                  ))}
                </div>
              )}

              {data!.conversations.length > 0 && (
                <div className="stack-md" style={{ gap: 4 }}>
                  <strong style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                    CONVERSAS
                  </strong>
                  {data!.conversations.map((c) => (
                    <Link
                      key={c.id}
                      to="/mensagens"
                      className="sidebar-link"
                      onClick={closeAndClear}
                      style={{ padding: '6px 8px', fontSize: '0.86rem' }}
                    >
                      <MessageSquare size={15} />
                      <span>{c.title}</span>
                    </Link>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
