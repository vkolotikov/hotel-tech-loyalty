import { describe, expect, it } from 'vitest'
import { movedSetupAddress } from './setupMoves'

describe('movedSetupAddress', () => {
  it('sends the old business section to the AI assistant and Integrations, part by part', () => {
    expect(movedSetupAddress('/crm/settings', '?tab=business')).toBe('/crm/assistant?tab=business')
    expect(movedSetupAddress('/crm/settings', '?tab=business&part=profile&for_brand=23')).toBe('/crm/assistant?tab=business&for_brand=23')
    expect(movedSetupAddress('/crm/settings', '?tab=business&part=email')).toBe('/crm/assistant?tab=email')
    expect(movedSetupAddress('/crm/settings', '?tab=business&part=lessons&for_brand=42')).toBe('/crm/assistant?tab=email&part=lessons&for_brand=42')
    expect(movedSetupAddress('/crm/settings', '?tab=business&part=mailbox')).toBe('/crm/integrations?tab=mailbox')
    expect(movedSetupAddress('/crm/settings', '?tab=business&part=nonsense')).toBe('/crm/assistant?tab=business')
  })

  it('moves lead forms, pop-ups and the AI spend to where they belong, keeping the rest of the address', () => {
    expect(movedSetupAddress('/crm/settings', '?tab=forms&form=7')).toBe('/crm/integrations?tab=forms&form=7')
    expect(movedSetupAddress('/crm/assistant', '?tab=popups')).toBe('/crm/widget?tab=popups')
    expect(movedSetupAddress('/crm/integrations', '?tab=ai')).toBe('/crm/assistant?tab=usage')
  })

  it('renames the two sections that were both called Behaviour, keeping their part', () => {
    expect(movedSetupAddress('/crm/assistant', '?tab=behaviour&part=model')).toBe('/crm/assistant?tab=chat&part=model')
    expect(movedSetupAddress('/crm/widget', '?tab=behaviour&part=hours')).toBe('/crm/widget?tab=conversation&part=hours')
    expect(movedSetupAddress('/crm/widget/', '?tab=behaviour')).toBe('/crm/widget?tab=conversation')
  })

  it('leaves every address that did not move alone', () => {
    expect(movedSetupAddress('/crm/settings', '')).toBeNull()
    expect(movedSetupAddress('/crm/settings', '?tab=pipelines')).toBeNull()
    expect(movedSetupAddress('/crm/assistant', '?tab=knowledge&part=documents')).toBeNull()
    expect(movedSetupAddress('/crm/widget', '?tab=install')).toBeNull()
    expect(movedSetupAddress('/crm/integrations', '?tab=channels')).toBeNull()
    expect(movedSetupAddress('/crm/leads', '?tab=business')).toBeNull()
  })
})
