using Shared.Models.Module;

namespace RRJK.Models;

public class RrjkConf : ModuleBaseConf
{
    /// <summary>Мягкий выключатель фич (API записи / auto_plugin), пока модуль загружен.</summary>
    public bool enable { get; set; } = true;

    /// <summary>Автоматически добавить {localhost}/rrjk.js в LampaWeb.customPlugins.</summary>
    public bool auto_plugin { get; set; } = true;

    /// <summary>Каталог для rr-stations-extra.json. Пусто → database/rrjk</summary>
    public string data_dir { get; set; } = "database/rrjk";

    /// <summary>Если задан — POST требует заголовок X-RRJK-Token или ?token=</summary>
    public string write_token { get; set; } = "";
}
