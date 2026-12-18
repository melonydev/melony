import { ATTACHMENT_TYPES, MelonyChat } from "@melony/react"
import "@melony/react/styles.css"
import { StrictMode, useState } from "react"
import { createRoot } from "react-dom/client"
import "./page.css"

const USERS = ["alice", "bob"] as const

function App() {
  const [user, setUser] = useState<(typeof USERS)[number]>("alice")

  return (
    <main className="page">
      <header className="page-header">
        <span className="page-brand">Melony SDK example</span>
        <label className="page-user">
          Signed in as
          <select value={user} onChange={(event) => setUser(event.target.value as typeof user)}>
            {USERS.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </header>
      <div className="page-chat">
        {/* key: switching users starts a fresh chat; history is per user on the server. */}
        <MelonyChat
          key={user}
          endpoint="/api/assistant"
          headers={{ "x-demo-user": user }}
          title="Order assistant"
          subtitle="Answers questions about your orders"
          // Types both platforms take; on Anthropic, ATTACHMENT_TYPES.anthropic adds PDFs.
          attachments={{ accept: ATTACHMENT_TYPES.openai }}
          autoFocus
        />
      </div>
    </main>
  )
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
