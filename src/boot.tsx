/** 真正的進入點：由 main.tsx 在語言決定之後才載入 */
import './app/palette'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './app/theme.css'
import App from './App.tsx'
import { StoreProvider } from './app/store.tsx'
import { ElevatorStoreProvider } from './app/elevatorStore.tsx'
import { ArmStoreProvider } from './pages/arm/armStore.tsx'
import { LangToggle } from './app/LangToggle.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LangToggle />
    <StoreProvider>
      <ElevatorStoreProvider>
        <ArmStoreProvider>
          <App />
        </ArmStoreProvider>
      </ElevatorStoreProvider>
    </StoreProvider>
  </StrictMode>,
)
