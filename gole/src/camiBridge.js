'use strict';

const fs = require('fs');
const config = require('./config');
const DeepSeekAgent = require('./agent');

let agent = null;
let initializing = false;
let running = false;
let activeRequestId = null;
const pendingPrompts = [];
const pendingApprovals = new Map();

// Termine une demande d’approbation en attente pour reprendre la boucle de l’agent.
function resolveApproval(approvalId, approved) {
  const resolve = pendingApprovals.get(approvalId);
  if (!resolve) return;
  pendingApprovals.delete(approvalId);
  resolve(approved);
}

// Envoie une réponse ou un événement au pont Cami.
function send(event, callback) {
  if (process.connected) process.send(event, callback);
}

// Signale une erreur au pont Cami.
function fail(error, requestId = null, callback) {
  send({
    type: 'error',
    requestId,
    message: error instanceof Error ? error.message : String(error)
  }, callback);
}

// Envoie une invite au flux Cami puis attend son traitement.
async function runPrompt(request) {
  if (!agent || running) return;
  running = true;
  activeRequestId = request.id;
  try {
    await agent.run(request.text);
  } catch (error) {
    fail(error, request.id);
  } finally {
    activeRequestId = null;
    running = false;
    send({ type: 'state', state: 'ready' });
    const next = pendingPrompts.shift();
    if (next) void runPrompt(next);
  }
}

// Démarre l’interface utilisateur.
async function start(workspacePath) {
  if (initializing || agent) return;
  initializing = true;
  try {
    const root = fs.realpathSync(workspacePath);
    if (!fs.statSync(root).isDirectory()) {
      throw new Error('Le dossier de travail de Gole est invalide.');
    }

    process.chdir(root);
    config.WORKING_DIR = root;
    config.BROWSER = process.env.CAMI_GOLE_BROWSER || 'cami-browser';
    config.AI = process.env.CAMI_GOLE_AI || 'deepseek';
    agent = new DeepSeekAgent({
      // Attend le choix de l’utilisateur Cami avant une action à risque.
      requestToolApproval: (name, args, { signal } = {}) => new Promise((resolve) => {
        const approvalId = require('node:crypto').randomUUID();
        if (signal?.aborted) {
          resolve(false);
          return;
        }
        const finish = (approved) => {
          signal?.removeEventListener('abort', onAbort);
          resolve(approved);
        };
        const onAbort = () => resolveApproval(approvalId, false);
        const timeout = setTimeout(() => {
          resolveApproval(approvalId, false);
          send({ type: 'tool-approval-expired', approvalId });
        }, 5 * 60_000);
        timeout.unref();
        pendingApprovals.set(approvalId, (approved) => {
          clearTimeout(timeout);
          finish(approved);
        });
        signal?.addEventListener('abort', onAbort, { once: true });
        if (!process.connected) {
          resolveApproval(approvalId, false);
          return;
        }
        process.send({ type: 'tool-approval-request', approvalId, name, args }, (error) => {
          if (error) resolveApproval(approvalId, false);
        });
      }),
      // Relaye tout événement agent vers le processus Cami.
      onEvent: (event) => send({ ...event, requestId: activeRequestId }),
      // Signale à Cami qu’une reconnexion navigateur est nécessaire.
      onLoginRequired: () => send({
        type: 'login-required',
        message: `La session ${agent?.browser?.provider?.label || config.AI} a expiré. Reconnectez-vous dans la fenêtre du navigateur ; Gole reprendra ensuite sa tâche.`
      }),
      // Informe Cami que la session navigateur a été restaurée.
      onLoginRestored: () => send({
        type: 'login-restored'
      })
    });
    send({ type: 'state', state: 'starting' });
    await agent.init();
    send({ type: 'state', state: 'ready' });

    const next = pendingPrompts.shift();
    if (next) void runPrompt(next);
  } catch (error) {
    await shutdown();
    fail(error, null, () => process.exit(1));
  } finally {
    initializing = false;
  }
}

// Ferme proprement les ressources puis termine le fonctionnement.
async function shutdown() {
  const current = agent;
  agent = null;
  if (!current) return;
  current.stop();
  try {
    await current.shutdown();
  } catch (error) {
    fail(error, activeRequestId);
  }
}

process.on('message', (message) => {
  if (!message || typeof message !== 'object') return;

  if (message.type === 'start' && typeof message.workspacePath === 'string') {
    void start(message.workspacePath);
    return;
  }

  if (message.type === 'prompt' && typeof message.text === 'string') {
    if (!agent) {
      pendingPrompts.push(message);
      return;
    }
    if (running) {
      pendingPrompts.push(message);
      return;
    }
    void runPrompt(message);
    return;
  }

  if (message.type === 'stop') {
    agent?.stop();
    for (const approvalId of pendingApprovals.keys()) {
      resolveApproval(approvalId, false);
    }
    if (initializing && agent?.browser) agent.browser.abort = true;
    return;
  }

  if (message.type === 'tool-approval-response' && typeof message.approvalId === 'string') {
    resolveApproval(message.approvalId, message.approved === true);
    return;
  }

  if (message.type === 'new-session') {
    if (!agent || running || pendingPrompts.length > 0) {
      send({
        type: 'session-reset-error',
        message: 'Attendez que la tâche en cours se termine avant de démarrer une nouvelle session.'
      });
      return;
    }
    send({ type: 'state', state: 'running' });
    void agent.newSession().then(
      () => {
        send({ type: 'state', state: 'ready' });
        send({ type: 'session-reset' });
      },
      (error) => {
        send({ type: 'state', state: 'ready' });
        send({
          type: 'session-reset-error',
          message: error instanceof Error ? error.message : String(error)
        });
      }
    );
    return;
  }

  if (message.type === 'shutdown') {
    for (const approvalId of pendingApprovals.keys()) {
      resolveApproval(approvalId, false);
    }
    void shutdown().finally(() => process.exit(0));
  }
});

process.on('disconnect', () => {
  void shutdown().finally(() => process.exit(0));
});
