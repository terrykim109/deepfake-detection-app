import React, { useState } from 'react'
import type { OnlineSearchInfo, OnlineSearchHit } from '../detection/detector'
import { Modal } from './Modal'

const PREVIEW_COUNT = 2

const MATCH_LABEL: Record<OnlineSearchHit['matchType'], string> = {
  exact: 'Exact match',
  visual: 'Visually similar',
  related: 'Related',
}

function matchClass(matchType: OnlineSearchHit['matchType']): string {
  if (matchType === 'exact') return 'online-search__badge online-search__badge--exact'
  if (matchType === 'visual') return 'online-search__badge online-search__badge--visual'
  return 'online-search__badge online-search__badge--related'
}

function StatsGrid({ data }: { data: OnlineSearchInfo }) {
  const items = [
    { value: data.totalCount, label: 'Results found', hint: 'Exact + visually similar' },
    { value: data.exactCount, label: 'Exact matches', hint: 'The same image, found online' },
    { value: data.visualCount, label: 'Visual matches', hint: 'Visually similar images' },
    { value: data.relatedCount, label: 'Related content', hint: 'Related results from the search' },
  ]
  return (
    <div className="summary-stats">
      {items.map((item) => (
        <div className="summary-stats__item" key={item.label}>
          <p className="summary-stats__number">{item.value}</p>
          <p className="summary-stats__label">{item.label}</p>
          <p className="summary-stats__hint">{item.hint}</p>
        </div>
      ))}
    </div>
  )
}

function ResultRow({ item }: { item: OnlineSearchHit }) {
  return (
    <li className="online-search__item">
      <div className="online-search__thumb" aria-hidden={!item.thumbnail}>
        {item.thumbnail ? (
          <img src={item.thumbnail} alt="" loading="lazy" referrerPolicy="no-referrer" />
        ) : (
          <span className="online-search__thumb-placeholder" />
        )}
      </div>
      <div className="online-search__meta">
        <span className={matchClass(item.matchType)}>{MATCH_LABEL[item.matchType]}</span>
        <a
          className="online-search__title"
          href={item.link}
          target="_blank"
          rel="noopener noreferrer"
        >
          {item.title}
        </a>
        <p className="online-search__source">{item.source || 'Unknown source'}</p>
      </div>
    </li>
  )
}

export const OnlineSearchPanel: React.FC<{ data: OnlineSearchInfo | null | undefined }> = ({
  data,
}) => {
  const [showAll, setShowAll] = useState(false)

  const results = data?.results ?? []
  const canExpand = results.length > PREVIEW_COUNT

  const countLabel = (() => {
    if (!data || data.status === 'error') return null
    if (data.status === 'empty' || data.totalCount === 0) return '0 relevant results found'
    const n = data.totalCount
    return `${n} relevant result${n === 1 ? '' : 's'} found`
  })()

  return (
    <section className="online-search" aria-labelledby="online-search-title">
      <div className="online-search__header">
        <h2 id="online-search-title" className="online-search__title-heading">
          Reverse image search
        </h2>
        {countLabel ? <p className="online-search__count">{countLabel}</p> : null}
      </div>

      {!data ? (
        <p className="online-search__state">Online search was not returned for this analysis.</p>
      ) : data.status === 'error' ? (
        <p className="online-search__state online-search__state--error" role="status">
          {data.error || 'Online search could not be completed. Deepfake detection results above are unaffected.'}
        </p>
      ) : data.status === 'empty' || results.length === 0 ? (
        <>
          <StatsGrid data={data} />
          <p className="online-search__state" role="status">
            No matching or visually similar images were found online for this upload.
          </p>
        </>
      ) : (
        <>
          <StatsGrid data={data} />
          <ul className="online-search__list">
            {results.slice(0, PREVIEW_COUNT).map((item) => (
              <ResultRow key={`${item.matchType}:${item.link}`} item={item} />
            ))}
          </ul>

          {canExpand ? (
            <button
              type="button"
              className="online-search__toggle"
              aria-haspopup="dialog"
              onClick={() => setShowAll(true)}
            >
              See more
            </button>
          ) : null}
        </>
      )}

      {data ? <p className="online-search__disclaimer">{data.disclaimer}</p> : null}

      {showAll && (
        <Modal
          className="online-search-modal"
          title="Seen online"
          subtitle={countLabel ?? `${results.length} results`}
          onClose={() => setShowAll(false)}
        >
          <ul className="online-search__list">
            {results.map((item) => (
              <ResultRow key={`${item.matchType}:${item.link}`} item={item} />
            ))}
          </ul>
        </Modal>
      )}
    </section>
  )
}
