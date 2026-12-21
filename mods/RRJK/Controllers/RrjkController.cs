using System;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Shared;

namespace RRJK.Controllers;

public class RrjkController : BaseController
{
    void SetCors()
    {
        HttpContext.Response.Headers["Access-Control-Allow-Origin"] = "*";
        HttpContext.Response.Headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
        HttpContext.Response.Headers["Access-Control-Allow-Headers"] = "Content-Type, X-RRJK-Token";
    }

    [HttpOptions]
    [AllowAnonymous]
    [Route("rrjk.js")]
    [Route("rrjk/stations")]
    [Route("rrjk/rr-stations-extra.json")]
    public ActionResult Options()
    {
        SetCors();
        return Ok();
    }

    /// <summary>Клиентский плагин Lampa. Плейсхолдеры sync/push → API этого модуля.</summary>
    [HttpGet]
    [AllowAnonymous]
    [Route("rrjk.js")]
    public ActionResult Plugin()
    {
        SetCors();
        SetHeadersNoCache();
        ModInit.EnsureAutoPluginPublic();

        var file = ModInit.FindPluginJs();
        if (file == null)
            return Content("/* RRJK: rr-jekovski.js not found in mods/RRJK/ */", "application/javascript; charset=utf-8");

        var js = System.IO.File.ReadAllText(file, Encoding.UTF8);
        var baseHost = host?.TrimEnd('/') ?? "";
        var stations = baseHost + "/rrjk/stations";

        js = js
            .Replace("{localhost}", baseHost)
            .Replace("{rrjk-sync}", stations)
            .Replace("{rrjk-push}", stations);

        // Если в файле ещё нет плейсхолдеров — подставляем через маркеры версии для /rrjk.js
        // Клиент сам детектит script src /rrjk.js; плейсхолдеры — доп. страховка для fallback URL.

        return Content(js, "application/javascript; charset=utf-8");
    }

    [HttpGet]
    [AllowAnonymous]
    [Route("rrjk/stations")]
    [Route("rrjk/rr-stations-extra.json")]
    public ActionResult GetStations()
    {
        SetCors();
        SetHeadersNoCache();

        try
        {
            Directory.CreateDirectory(ModInit.DataDir);
            if (!System.IO.File.Exists(ModInit.StationsPath))
                System.IO.File.WriteAllText(ModInit.StationsPath, "[]", Encoding.UTF8);

            var json = System.IO.File.ReadAllText(ModInit.StationsPath, Encoding.UTF8);
            if (string.IsNullOrWhiteSpace(json))
                json = "[]";

            return Content(json, "application/json; charset=utf-8");
        }
        catch (Exception ex)
        {
            return StatusCode(500, new { ok = false, error = ex.Message });
        }
    }

    [HttpPost]
    [AllowAnonymous]
    [Route("rrjk/stations")]
    [Route("rrjk/rr-stations-extra.json")]
    public async Task<ActionResult> PostStations()
    {
        SetCors();

        if (!ModInit.IsEnabled)
            return StatusCode(503, new { ok = false, error = "RRJK disabled" });

        if (!CheckWriteToken())
            return Unauthorized(new { ok = false, error = "invalid token" });

        string body;
        using (var reader = new StreamReader(HttpContext.Request.Body, Encoding.UTF8))
            body = await reader.ReadToEndAsync();

        if (string.IsNullOrWhiteSpace(body))
            return BadRequest(new { ok = false, error = "empty body" });

        body = body.Trim();
        if (!(body.StartsWith("[") || body.StartsWith("{")))
            return BadRequest(new { ok = false, error = "expected JSON array or object" });

        try
        {
            // лёгкая проверка парса без жёсткой схемы
            Newtonsoft.Json.Linq.JToken.Parse(body);

            Directory.CreateDirectory(ModInit.DataDir);
            var tmp = ModInit.StationsPath + ".tmp";
            await System.IO.File.WriteAllTextAsync(tmp, body, Encoding.UTF8);
            System.IO.File.Copy(tmp, ModInit.StationsPath, overwrite: true);
            try { System.IO.File.Delete(tmp); } catch { /* ignore */ }

            return Json(new { ok = true });
        }
        catch (Exception ex)
        {
            return BadRequest(new { ok = false, error = ex.Message });
        }
    }

    bool CheckWriteToken()
    {
        var expected = ModInit.conf?.write_token;
        if (string.IsNullOrWhiteSpace(expected))
            return true;

        var header = HttpContext.Request.Headers["X-RRJK-Token"].ToString();
        if (string.Equals(header, expected, StringComparison.Ordinal))
            return true;

        if (HttpContext.Request.Query.TryGetValue("token", out var q) &&
            string.Equals(q.ToString(), expected, StringComparison.Ordinal))
            return true;

        return false;
    }
}
