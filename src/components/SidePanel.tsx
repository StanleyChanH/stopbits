import { ConnectionSection } from './panels/ConnectionSection'
import { ProtocolSection } from './panels/ProtocolSection'
import { ChannelsSection } from './panels/ChannelsSection'
import { SendSection } from './panels/SendSection'
import { PresetSection } from './panels/PresetSection'

export function SidePanel() {
  return (
    <aside className="side" aria-label="controls">
      <ConnectionSection />
      <ProtocolSection />
      <ChannelsSection />
      <SendSection />
      <PresetSection />
    </aside>
  )
}
