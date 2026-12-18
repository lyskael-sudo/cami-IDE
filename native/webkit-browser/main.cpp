#include "browser.h"

#include <climits>
#include <cerrno>
#include <cstdlib>
#include <iostream>
#include <unistd.h>

namespace {
// Retourne la vue active dans l’onglet courant.
WebKitWebView* current_view(cami::Browser* browser) {
  if (!browser || !browser->notebook) return nullptr;
  const int page = gtk_notebook_get_current_page(browser->notebook);
  if (page < 0) return nullptr;
  GtkWidget* widget = gtk_notebook_get_nth_page(browser->notebook, page);
  return widget ? WEBKIT_WEB_VIEW(widget) : nullptr;
}

  // Charge l’adresse saisie ou affiche une erreur si elle est invalide.
void on_address_activate(GtkEntry* entry, gpointer data) {
  auto* browser = static_cast<cami::Browser*>(data);
  WebKitWebView* view = current_view(browser);
  if (!view) return;

  const char* text = gtk_entry_get_text(entry);
  std::string url = text ? text : "";
  if (url.find("://") == std::string::npos && url.rfind("about:", 0) != 0) {
    url = "http://" + url;
  }
  if (!cami::valid_web_url(url.c_str())) {
    gtk_widget_error_bell(GTK_WIDGET(entry));
    return;
  }
  webkit_web_view_load_uri(view, url.c_str());
}

  // Revient à la page précédente si l’historique le permet.
void on_back_clicked(GtkButton*, gpointer data) {
  WebKitWebView* view = current_view(static_cast<cami::Browser*>(data));
  if (view && webkit_web_view_can_go_back(view)) webkit_web_view_go_back(view);
}

  // Avance dans l’historique si une page suivante existe.
void on_forward_clicked(GtkButton*, gpointer data) {
  WebKitWebView* view = current_view(static_cast<cami::Browser*>(data));
  if (view && webkit_web_view_can_go_forward(view)) webkit_web_view_go_forward(view);
}

  // Recharge la page actuellement affichée.
void on_reload_clicked(GtkButton*, gpointer data) {
  WebKitWebView* view = current_view(static_cast<cami::Browser*>(data));
  if (view) webkit_web_view_reload(view);
}

  // Crée une nouvelle page WebKit vierge.
void on_new_tab_clicked(GtkButton*, gpointer data) {
  auto* browser = static_cast<cami::Browser*>(data);
  if (browser && browser->notebook) {
    WebKitWebView* view = cami::create_view(browser, browser->next_page_id++);
    webkit_web_view_load_uri(view, "about:blank");
  }
}

  // Met à jour la barre d’adresse et annonce le nouvel onglet actif.
void on_switch_page(GtkNotebook*, GtkWidget* page, guint, gpointer data) {
  auto* browser = static_cast<cami::Browser*>(data);
  if (!browser || !browser->url_entry || !page) return;
  WebKitWebView* view = WEBKIT_WEB_VIEW(page);
  const char* url = webkit_web_view_get_uri(view);
  const char* title = webkit_web_view_get_title(view);
  gtk_entry_set_text(GTK_ENTRY(browser->url_entry), url ? url : "");
  const int page_id =
      GPOINTER_TO_INT(g_object_get_data(G_OBJECT(view), "cami-page-id"));
  JsonBuilder* builder = json_builder_new();
  json_builder_begin_object(builder);
  json_builder_set_member_name(builder, "event");
  json_builder_add_string_value(builder, "activePage");
  json_builder_set_member_name(builder, "pageId");
  json_builder_add_int_value(builder, page_id);
  json_builder_end_object(builder);
  JsonNode* root = json_builder_get_root(builder);
  cami::write_json(root);
  json_node_free(root);
  g_object_unref(builder);
  if (browser->window) {
    gtk_window_set_title(
        GTK_WINDOW(browser->window),
        title && *title ? title : "Cami — Navigateur WebKit");
  }
}

  // Lit et valide un entier de configuration provenant de l’environnement.
bool read_environment_int(const char* name, int* value, bool* present) {
  const char* raw = std::getenv(name);
  if (!raw) return true;

  char* end = nullptr;
  const long parsed = std::strtol(raw, &end, 10);
  if (end == raw || *end != '\0' || parsed < INT_MIN || parsed > INT_MAX) {
    std::cerr << "[cami-webkit] Invalid " << name << " value." << std::endl;
    return false;
  }

  return true;
}

}  // namespace

  // Initialise GTK, la fenêtre WebKit et la boucle principale du navigateur.
int main(int argc, char** argv) {
  if (argc < 2 || !*argv[1]) {
    std::cerr << "Usage: cami-webkit-browser PROFILE_DIRECTORY [URL]" << std::endl;
    return 2;
  }

  gtk_init(&argc, &argv);
  int companion_x = 0;
  int companion_y = 0;
  int companion_width = 1280;
  int companion_height = 800;
  bool has_x = false;
  bool has_y = false;
  bool has_width = false;
  bool has_height = false;
  if (!read_environment_int("CAMI_COMPANION_X", &companion_x, &has_x) ||
      !read_environment_int("CAMI_COMPANION_Y", &companion_y, &has_y) ||
      !read_environment_int("CAMI_COMPANION_WIDTH", &companion_width, &has_width) ||
      !read_environment_int("CAMI_COMPANION_HEIGHT", &companion_height, &has_height)) {
    return 2;
  }
  if (has_x != has_y || has_width != has_height ||
      (has_width && (companion_width < 320 || companion_width > 8192)) ||
      (has_height && (companion_height < 240 || companion_height > 8192))) {
    std::cerr << "[cami-webkit] Invalid companion window geometry." << std::endl;
    return 2;
  }

  cami::Browser browser;
  browser.profile_path = argv[1];
  if (g_mkdir_with_parents(browser.profile_path.c_str(), 0700) != 0) {
    std::cerr << "[cami-webkit] Cannot create profile directory: "
              << g_strerror(errno) << std::endl;
    return 2;
  }
  const std::string cache_path = browser.profile_path + "/cache";
  if (g_mkdir_with_parents(cache_path.c_str(), 0700) != 0) {
    std::cerr << "[cami-webkit] Cannot create cache directory: "
              << g_strerror(errno) << std::endl;
    return 2;
  }

  WebKitWebsiteDataManager* data_manager =
      webkit_website_data_manager_new("base-data-directory",
                                      browser.profile_path.c_str(),
                                      "base-cache-directory",
                                      cache_path.c_str(),
                                      nullptr);
  browser.context = webkit_web_context_new_with_website_data_manager(data_manager);
  g_object_unref(data_manager);

  browser.window = gtk_window_new(GTK_WINDOW_TOPLEVEL);
  gtk_window_set_title(GTK_WINDOW(browser.window), "Cami — Navigateur WebKit");
  gtk_window_set_default_size(
      GTK_WINDOW(browser.window), companion_width, companion_height);
  gtk_window_set_keep_above(GTK_WINDOW(browser.window), TRUE);
  if (has_x && has_y) {
    gtk_window_move(GTK_WINDOW(browser.window), companion_x, companion_y);
  }
  GtkWidget* content = gtk_box_new(GTK_ORIENTATION_VERTICAL, 0);
  GtkWidget* toolbar = gtk_box_new(GTK_ORIENTATION_HORIZONTAL, 5);
  gtk_container_set_border_width(GTK_CONTAINER(toolbar), 6);
  GtkWidget* back = gtk_button_new_with_label("←");
  GtkWidget* forward = gtk_button_new_with_label("→");
  GtkWidget* reload = gtk_button_new_with_label("↻");
  GtkWidget* new_tab = gtk_button_new_with_label("+");
  browser.url_entry = gtk_entry_new();
  gtk_entry_set_placeholder_text(GTK_ENTRY(browser.url_entry), "http://localhost:3000");
  gtk_entry_set_activates_default(GTK_ENTRY(browser.url_entry), TRUE);
  gtk_box_pack_start(GTK_BOX(toolbar), back, FALSE, FALSE, 0);
  gtk_box_pack_start(GTK_BOX(toolbar), forward, FALSE, FALSE, 0);
  gtk_box_pack_start(GTK_BOX(toolbar), reload, FALSE, FALSE, 0);
  gtk_box_pack_start(GTK_BOX(toolbar), browser.url_entry, TRUE, TRUE, 0);
  gtk_box_pack_start(GTK_BOX(toolbar), new_tab, FALSE, FALSE, 0);
  g_signal_connect(browser.url_entry, "activate", G_CALLBACK(on_address_activate), &browser);
  g_signal_connect(back, "clicked", G_CALLBACK(on_back_clicked), &browser);
  g_signal_connect(forward, "clicked", G_CALLBACK(on_forward_clicked), &browser);
  g_signal_connect(reload, "clicked", G_CALLBACK(on_reload_clicked), &browser);
  g_signal_connect(new_tab, "clicked", G_CALLBACK(on_new_tab_clicked), &browser);
  gtk_box_pack_start(GTK_BOX(content), toolbar, FALSE, FALSE, 0);
  browser.notebook = GTK_NOTEBOOK(gtk_notebook_new());
  gtk_notebook_set_scrollable(browser.notebook, TRUE);
  g_signal_connect(browser.notebook, "switch-page", G_CALLBACK(on_switch_page), &browser);
  gtk_box_pack_start(GTK_BOX(content), GTK_WIDGET(browser.notebook), TRUE, TRUE, 0);
  gtk_container_add(GTK_CONTAINER(browser.window), content);
  g_signal_connect(browser.window, "delete-event", G_CALLBACK(cami::on_delete_event), nullptr);
  g_signal_connect(browser.window, "destroy", G_CALLBACK(cami::on_window_destroyed), &browser);
  WebKitWebView* initial_view = cami::create_view(&browser, 0);
  gtk_widget_show_all(browser.window);
  gtk_window_present(GTK_WINDOW(browser.window));

  browser.input = g_io_channel_unix_new(STDIN_FILENO);
  g_io_channel_set_encoding(browser.input, nullptr, nullptr);
  g_io_channel_set_buffered(browser.input, TRUE);
  browser.input_watch = g_io_add_watch(
      browser.input, static_cast<GIOCondition>(G_IO_IN | G_IO_HUP | G_IO_ERR),
      cami::on_stdin_ready, &browser);

  const char* initial_url = argc > 2 ? argv[2] : "about:blank";
  if (cami::valid_web_url(initial_url)) {
    webkit_web_view_load_uri(initial_view, initial_url);
  }
  gtk_main();
  if (browser.input_watch) g_source_remove(browser.input_watch);
  if (browser.input) g_io_channel_unref(browser.input);
  g_object_unref(browser.context);
  return 0;
}
