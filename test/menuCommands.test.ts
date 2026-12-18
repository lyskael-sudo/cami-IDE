import assert from 'node:assert/strict'
import test from 'node:test'
import { isMenuCommand, MENU_COMMANDS } from '../src/menuCommands'

// Vérifie que chaque commande déclarée est reconnue par le validateur.
test('all declared menu commands pass runtime validation', () => {
  for (const command of MENU_COMMANDS) {
    assert.equal(isMenuCommand(command), true)
  }
})

// Vérifie que le validateur refuse les entrées ne correspondant pas à une commande.
test('unknown menu command inputs are rejected', () => {
  for (const input of [null, undefined, 1, {}, 'open-external-url']) {
    assert.equal(isMenuCommand(input), false)
  }
})
