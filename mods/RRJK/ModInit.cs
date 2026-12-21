using System;
using System.Collections;
using System.IO;
using System.Reflection;
using RRJK.Models;
using Shared.Models.Events;
using Shared.Models.Module;
using Shared.Models.Module.Interfaces;
using Shared.Services;

namespace RRJK;

public class ModInit : IModuleLoaded
{
    public static string modpath { get; private set; } = "mods/RRJK";

    public static RrjkConf conf { get; private set; } = new();

    static readonly object _pluginSync = new();

    public void Loaded(InitspaceModel initspace)
    {
        if (!string.IsNullOrWhiteSpace(initspace?.path))
            modpath = initspace.path;

        UpdateConf();
        EventListener.UpdateInitFile += UpdateConf;

        EnsureDataDir();
        TrySeedStationsFromPlugins();
        EnsureAutoPlugin();

        // LampaWeb грузится после mods/ и пересоздаёт conf — догоняем auto_plugin
        _ = System.Threading.Tasks.Task.Run(async () =>
        {
            for (var i = 0; i < 20; i++)
            {
                await System.Threading.Tasks.Task.Delay(500);
                EnsureAutoPlugin();
            }
        });
    }

    public void Dispose()
    {
        EventListener.UpdateInitFile -= UpdateConf;
    }

    static void UpdateConf()
    {
        conf = ModuleInvoke.Init("RRJK", new RrjkConf
        {
            enable = true,
            auto_plugin = true,
            data_dir = "database/rrjk",
            write_token = ""
        }) ?? new RrjkConf();

        EnsureDataDir();

        // После UpdateInitFile LampaWeb тоже обновляет customPlugins — чуть позже
        _ = System.Threading.Tasks.Task.Run(async () =>
        {
            await System.Threading.Tasks.Task.Delay(300);
            EnsureAutoPlugin();
        });
    }

    public static string DataDir =>
        string.IsNullOrWhiteSpace(conf?.data_dir) ? "database/rrjk" : conf.data_dir;

    public static string StationsPath => Path.Combine(DataDir, "rr-stations-extra.json");

    public static bool IsEnabled => conf?.enable != false;

    static void EnsureDataDir()
    {
        try
        {
            Directory.CreateDirectory(DataDir);
        }
        catch
        {
            // ignore
        }
    }

    /// <summary>
    /// Если файл ещё пуст — подхватить уже лежащий plugins/wwwroot/rr-stations-extra.json (домашний сетап).
    /// </summary>
    static void TrySeedStationsFromPlugins()
    {
        try
        {
            if (File.Exists(StationsPath) && new FileInfo(StationsPath).Length > 2)
                return;

            foreach (var candidate in new[]
                     {
                         "plugins/wwwroot/rr-stations-extra.json",
                         "wwwroot/plugins/rr-stations-extra.json",
                         "plugins/rr-stations-extra.json"
                     })
            {
                if (!File.Exists(candidate))
                    continue;

                File.Copy(candidate, StationsPath, overwrite: false);
                return;
            }

            if (!File.Exists(StationsPath))
                File.WriteAllText(StationsPath, "[]");
        }
        catch
        {
            // ignore
        }
    }

    /// <summary>
    /// Copy → mods/ → Record JK в Lampa без ручного customPlugins.
    /// LampaWeb лежит в другой сборке — добавляем через reflection.
    /// </summary>
    public static void EnsureAutoPluginPublic() => EnsureAutoPlugin();

    static void EnsureAutoPlugin()
    {
        if (!IsEnabled || conf?.auto_plugin == false)
            return;

        lock (_pluginSync)
        {
            try
            {
                foreach (var asm in AppDomain.CurrentDomain.GetAssemblies())
                {
                    Type modInitType;
                    try
                    {
                        modInitType = asm.GetType("LampaWeb.ModInit", throwOnError: false);
                    }
                    catch
                    {
                        continue;
                    }

                    if (modInitType == null)
                        continue;

                    var confMember = (MemberInfo)modInitType.GetField("conf", BindingFlags.Public | BindingFlags.Static)
                                     ?? modInitType.GetProperty("conf", BindingFlags.Public | BindingFlags.Static);
                    if (confMember == null)
                        continue;

                    object lwConf = confMember switch
                    {
                        FieldInfo f => f.GetValue(null),
                        PropertyInfo p => p.GetValue(null),
                        _ => null
                    };
                    if (lwConf == null)
                        continue;

                    var pluginsProp = lwConf.GetType().GetProperty("customPlugins");
                    if (pluginsProp == null)
                        continue;

                    var pluginType = asm.GetType("LampaWeb.LampaPlugin") ?? FindLampaPluginType();
                    if (pluginType == null)
                        return;

                    var list = pluginsProp.GetValue(lwConf) as IList;
                    if (list == null)
                    {
                        var listType = typeof(System.Collections.Generic.List<>).MakeGenericType(pluginType);
                        list = (IList)Activator.CreateInstance(listType);
                        pluginsProp.SetValue(lwConf, list);
                    }

                    const string marker = "/rrjk.js";
                    foreach (var item in list)
                    {
                        if (item == null)
                            continue;
                        var url = item.GetType().GetProperty("url")?.GetValue(item) as string;
                        if (!string.IsNullOrEmpty(url) &&
                            url.IndexOf(marker, StringComparison.OrdinalIgnoreCase) >= 0)
                            return;
                    }

                    object plugin;
                    try
                    {
                        plugin = Activator.CreateInstance(
                            pluginType,
                            "{localhost}/rrjk.js",
                            1,
                            "Record JK",
                            "jekovski");
                    }
                    catch
                    {
                        plugin = Activator.CreateInstance(pluginType);
                        pluginType.GetProperty("url")?.SetValue(plugin, "{localhost}/rrjk.js");
                        pluginType.GetProperty("status")?.SetValue(plugin, 1);
                        pluginType.GetProperty("name")?.SetValue(plugin, "Record JK");
                        pluginType.GetProperty("author")?.SetValue(plugin, "jekovski");
                    }

                    list.Add(plugin);
                    return;
                }
            }
            catch
            {
                // без LampaWeb — API всё равно доступен, плагин можно добавить вручную
            }
        }
    }

    static Type FindLampaPluginType()
    {
        foreach (var asm in AppDomain.CurrentDomain.GetAssemblies())
        {
            try
            {
                var t = asm.GetType("LampaWeb.LampaPlugin", throwOnError: false);
                if (t != null)
                    return t;
            }
            catch
            {
                // ignore
            }
        }

        return null;
    }

    public static string FindPluginJs()
    {
        foreach (var p in new[]
                 {
                     Path.Combine(modpath, "rr-jekovski.js"),
                     "mods/RRJK/rr-jekovski.js",
                     "module/RRJK/rr-jekovski.js",
                     "plugins/wwwroot/rr-jekovski.js",
                     "wwwroot/plugins/rr-jekovski.js",
                     "plugins/rr-jekovski.js"
                 })
        {
            if (File.Exists(p))
                return p;
        }

        return null;
    }
}
