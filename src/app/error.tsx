'use client'

export default function Failure({ error }: { error: Error }) {
  return (
    <main className="loader">
      <h1>Something went wrong</h1>
      <p className="error" role="alert">
        {error.message}
      </p>
      <p>Reload the page to start again, then open a different file.</p>
      <p>
        <button type="button" onClick={() => location.assign(location.pathname)}>
          Reload
        </button>
      </p>
    </main>
  )
}
