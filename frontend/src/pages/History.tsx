import React, { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { Modal } from '../components/Modal'
import { hasManipulationScore, isFlaggedAsManipulated, useAppState, type SortOrder } from '../state/AppState'
import { Alert, Button, Card, EmptyState, IconButton, PageHeader, Select, TextField, Toast, TrashIcon, VerdictBadge } from '../components/ui'

const SORT_OPTIONS = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'score-desc', label: 'Highest manipulation score first' },
  { value: 'score-asc', label: 'Lowest manipulation score first' },
]
const HISTORY_PAGE_SIZE = 10

/* Figma frames "History" (3:188), "Sorting" (126:162),
   "DeletePopUp" (156:118) and "Deleted History" (117:101) — one screen
   with a sort control, a delete confirmation and a success banner. */
export const History: React.FC = () => {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const {
    sortedHistory,
    historyLoading,
    historyLoadError,
    sortOrder,
    setSortOrder,
    deleteResult,
  } = useAppState()
  const [searchQuery, setSearchQuery] = useState('')
  const [currentPage, setCurrentPage] = useState(1)
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [showDeleted, setShowDeleted] = useState(false)
  const toastTimer = useRef<number>()

  useEffect(() => () => window.clearTimeout(toastTimer.current), [])

  const normalizedSearch = searchQuery.trim().toLowerCase()
  const category = searchParams.get('category')
  const categoryLabel =
    category === 'manipulated'
      ? 'Potentially manipulated'
      : category === 'authentic'
        ? 'No strong manipulation indicators'
        : null
  const categoryHistory =
    category === 'manipulated'
      ? sortedHistory.filter(isFlaggedAsManipulated)
      : category === 'authentic'
        ? sortedHistory.filter((row) => row.verdict === 'real')
        : sortedHistory
  const filteredHistory = normalizedSearch
    ? categoryHistory.filter((row) => row.fileName.toLowerCase().includes(normalizedSearch))
    : categoryHistory
  const pageCount = Math.max(1, Math.ceil(filteredHistory.length / HISTORY_PAGE_SIZE))
  const visiblePage = Math.min(currentPage, pageCount)
  const firstResultIndex = (visiblePage - 1) * HISTORY_PAGE_SIZE
  const pageHistory = filteredHistory.slice(firstResultIndex, firstResultIndex + HISTORY_PAGE_SIZE)

  useEffect(() => {
    setCurrentPage(1)
  }, [normalizedSearch, sortOrder, category])

  const confirmDelete = async () => {
    if (!pendingDelete) return
    setDeleteError(null)
    try {
      await deleteResult(pendingDelete)
      setPendingDelete(null)
      setShowDeleted(true)
      /* Restart the timer so a second delete gets a full toast rather than
         inheriting the tail of the first one. */
      window.clearTimeout(toastTimer.current)
      toastTimer.current = window.setTimeout(() => setShowDeleted(false), 2400)
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'Could not delete this result.')
    }
  }

  const open = (id: string) => navigate(`/result/${id}`)

  return (
    <AppShell>
      {showDeleted && <Toast message="Successfully Deleted!" />}

      <PageHeader
        title="History"
        actions={
          <div className="history-actions">
            <TextField
              className="history-search"
              label="Search by image name"
              hideLabel
              type="search"
              variant="filled"
              placeholder="Search image..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            <Select
              label="Sort by"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as SortOrder)}
              options={SORT_OPTIONS}
            />
          </div>
        }
      />

      {categoryLabel && (
        <div className="history-category-filter" role="status">
          <span>Showing: {categoryLabel}</span>
          <Button variant="link" size="sm" onClick={() => navigate('/history')}>
            Clear filter
          </Button>
        </div>
      )}

      <Card className="history-card" padding="md">
        {historyLoading && sortedHistory.length === 0 ? (
          <EmptyState message="Loading your history..." />
        ) : sortedHistory.length === 0 && historyLoadError ? (
          <EmptyState message="Could not load your history. Please try again." />
        ) : sortedHistory.length === 0 ? (
          <EmptyState icon="/assets/icon-file.svg" message="No saved results yet." />
        ) : filteredHistory.length === 0 ? (
          <EmptyState
            message={
              categoryLabel
                ? `No ${categoryLabel.toLowerCase()} results${normalizedSearch ? ` match "${searchQuery.trim()}"` : ''}.`
                : `No images found matching "${searchQuery.trim()}".`
            }
          />
        ) : (
          <ul className="history-list" aria-label="History results" tabIndex={0}>
            {pageHistory.map((row) => (
              <Card as="li" padding="none" interactive className="history-row" key={row.id}>
                {/* Whole-row button opens the result; delete is a sibling so
                    controls are never nested (WCAG 4.1.2). */}
                <button
                  type="button"
                  className="history-row-open"
                  onClick={() => open(row.id)}
                >
                  <span className="history-row-info">
                    <span className="history-row-name">{row.fileName}</span>
                    <span className="history-row-meta">
                      <VerdictBadge verdict={row.verdict} label={row.verdictLabel} size="sm" />
                      {hasManipulationScore(row.verdictLabel) && (
                        <span>Manipulation score {Math.round(row.confidence)}/100</span>
                      )}
                    </span>
                    {hasManipulationScore(row.verdictLabel) && (
                      <span
                        className={`history-row__scorebar history-row__scorebar--${row.verdict}`}
                        role="img"
                        aria-label={`Manipulation score ${Math.round(row.confidence)} out of 100`}
                      >
                        <span
                          className="history-row__scorefill"
                          style={{ width: `${Math.max(0, Math.min(100, Math.round(row.confidence)))}%` }}
                        />
                      </span>
                    )}
                    <span className="history-row-time">{row.timestamp}</span>
                  </span>
                </button>

                <IconButton
                  className="history-row-delete"
                  icon="/assets/icon-x-octagon.svg"
                  label={`Delete ${row.fileName}`}
                  onClick={() => setPendingDelete(row.id)}
                />
              </Card>
            ))}
          </ul>
        )}
        {filteredHistory.length > 0 && (
          <nav className="history-pagination" aria-label="History pagination">
            <span className="history-pagination__summary" aria-live="polite">
              Showing {firstResultIndex + 1}-{Math.min(firstResultIndex + HISTORY_PAGE_SIZE, filteredHistory.length)} of {filteredHistory.length}
            </span>
            {pageCount > 1 && (
              <div className="history-pagination__controls">
                <span className="history-pagination__page">Page {visiblePage} of {pageCount}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={visiblePage <= 1}
                  onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
                >
                  Previous
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={visiblePage >= pageCount}
                  onClick={() => setCurrentPage((page) => Math.min(pageCount, page + 1))}
                >
                  Next
                </Button>
              </div>
            )}
          </nav>
        )}
      </Card>
      {historyLoadError && <Alert tone="error">{historyLoadError}</Alert>}

      {pendingDelete && (
        <Modal
          title="Delete Result?"
          subtitle="This result will be removed from your History. This can't be undone."
          icon={<TrashIcon />}
          tone="danger"
          onClose={() => {
            setPendingDelete(null)
            setDeleteError(null)
          }}
          actions={
            <>
              <Button
                variant="ghost"
                onClick={() => {
                  setPendingDelete(null)
                  setDeleteError(null)
                }}
              >
                Cancel
              </Button>
              <Button variant="danger" onClick={confirmDelete}>
                Delete
              </Button>
            </>
          }
        >
          {deleteError && <Alert tone="error">{deleteError}</Alert>}
        </Modal>
      )}
    </AppShell>
  )
}
