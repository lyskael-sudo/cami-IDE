#pragma once

#include <gtk/gtk.h>
#include <webkit2/webkit2.h>
#include <json-glib/json-glib.h>

#include <string>
#include <unordered_map>
#include <vector>

namespace cami {

struct Browser {
  GtkWidget* window = nullptr;
  GtkWidget* url_entry = nullptr;
  GtkNotebook* notebook = nullptr;
  WebKitWebContext* context = nullptr;
  std::vector<WebKitWebView*> views;
  GIOChannel* input = nullptr;
  guint input_watch = 0;
  int next_page_id = 1;
  std::string profile_path;
  bool ready_sent = false;
  unsigned int next_eval_id = 1;
  std::unordered_map<int, std::string> navigation_requests;
  std::unordered_map<int, std::string> navigation_targets;
  std::unordered_map<int, bool> navigation_started;
};

struct Request {
  std::string id;
  std::string path;
  int page_id = 0;
};

struct EvalRequest {
  std::string id;
  std::string key;
  WebKitWebView* view = nullptr;
  unsigned int attempts = 0;
};

  // Retrouve une vue WebKit à partir de son identifiant de page.
WebKitWebView* get_view(Browser* browser, int page_id);
  // Retourne l’identifiant de page contenu dans les paramètres.
int get_page_id(JsonObject* params);
  // Sérialise un nœud JSON et l’écrit sur la sortie standard.
void write_json(JsonNode* node);
  // Envoie une réponse JSON réussie ou une erreur au client.
void send_response(const std::string& id, JsonNode* result, const char* error = nullptr);
  // Envoie une valeur texte comme résultat JSON.
void send_string_response(const std::string& id, const char* value);
  // Annonce une seule fois que le navigateur est prêt.
void send_ready_event(Browser* browser, const char* uri);
  // Vérifie que l’URL est autorisée pour le navigateur.
bool valid_web_url(const char* raw_url);
  // Extrait une chaîne depuis un membre JSON lorsqu’elle est valide.
const char* get_string_member(JsonObject* object, const char* name);
  // Crée une nouvelle vue WebKit et configure ses gestionnaires.
WebKitWebView* create_view(Browser* browser, int page_id);
  // Synchronise l’état de chargement et les événements de navigation.
void on_load_changed(WebKitWebView* view, WebKitLoadEvent event, gpointer data);
  // Signale un échec de chargement et annule toute navigation en attente.
gboolean on_load_failed(WebKitWebView* view, WebKitLoadEvent event, const gchar* failing_uri,
                        GError* error, gpointer data);
  // Démarre l’interrogation après le lancement d’une évaluation JavaScript.
void on_eval_started(GObject* object, GAsyncResult* result, gpointer data);
  // Enregistre la capture WebKit demandée sous forme de fichier PNG.
void on_snapshot_finished(GObject* object, GAsyncResult* result, gpointer data);
  // Interrompt la fermeture GTK afin de notifier le navigateur avant de quitter.
gboolean on_delete_event(GtkWidget* widget, GdkEvent* event, gpointer data);
  // Termine la boucle principale lorsque la fenêtre est détruite.
void on_window_destroyed(GtkWidget* widget, gpointer data);
  // Ferme une page et met fin aux opérations qui lui sont liées.
void close_view(Browser* browser, WebKitWebView* view);
  // Interprète une commande JSON et exécute l’action du navigateur.
void handle_request(Browser* browser, JsonObject* object);
  // Lit et valide les commandes reçues sur l’entrée standard.
gboolean on_stdin_ready(GIOChannel* channel, GIOCondition condition, gpointer data);

}  // namespace cami
