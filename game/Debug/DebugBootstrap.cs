using Fafagame.Sim;
using Fafagame.View;
using Godot;
using ImGuiGodot;
using ImGuiNET;

namespace Fafagame.Debug;

public partial class DebugBootstrap : Node
{
    private bool _open;
    private bool _f1;

    public override void _Ready()
    {
        if (!OS.IsDebugBuild() || DisplayServer.GetName() == "headless") return;
        TryLoadChineseFont();
    }

    public override void _Process(double delta)
    {
        if (!OS.IsDebugBuild()) return;
        var down = Input.IsPhysicalKeyPressed(Key.F1);
        if (down && !_f1) _open = !_open;
        _f1 = down;
        if (!_open) return;

        var game = GetNodeOrNull<IslandGame>("/root/Main");
        if (game == null) return;
        var world = game.World;
        if (world == null) return;
        ImGui.Begin("调试 (F1)");
        var date = world.DateVisible ? $"{world.WeekdayLabel} 第 {world.Day} 天" : "日期隐藏";
        ImGui.Text($"{date}  {world.Hour:00}:{world.Minute:00}");
        ImGui.Text($"体力 {world.Stamina}/{world.StaminaMax}   金币 {world.Gold}");
        var reason = world.Describe(world.LastReject);
        if (reason.Length > 0) ImGui.Text(reason);
        if (ImGui.Button("+1 小时")) world.Debug.AddHours(1);
        ImGui.SameLine();
        if (ImGui.Button("睡觉")) world.Debug.SleepNow();
        ImGui.SameLine();
        if (ImGui.Button("下个商人日")) world.Debug.JumpToNextMerchantDay();
        if (ImGui.Button("补满体力")) world.Debug.FillStamina();
        ImGui.SameLine();
        if (ImGui.Button("+10 金")) world.Debug.AddGold(10);
        ImGui.SameLine();
        if (ImGui.Button("-10 金")) world.Debug.AddGold(-10);
        var column = 0;
        foreach (var def in world.Catalog.Items)
        {
            if (column > 0) ImGui.SameLine();
            if (ImGui.Button(def.Name)) world.Debug.GiveItem(def.Id, 1);
            column = (column + 1) % 4;
        }
        if (world.Bag.EquippedPack == null && world.Count("satchel") == 0 && ImGui.Button("发一个行囊"))
            world.Debug.GiveItem("satchel", 1);
        if (world.Count("satchel") > 0 && ImGui.Button("装备行囊"))
            world.Debug.EquipPack("satchel");
        if (ImGui.Button("浇完耕地")) world.Debug.WaterAll();
        ImGui.SameLine();
        if (ImGui.Button("作物长一步")) world.Debug.GrowAllCrops();

        ImGui.Separator();
        ImGui.Text("引导（玩家看不到）");
        var opening = world.OpeningSeen;
        if (ImGui.Checkbox("开场已看完", ref opening)) world.Debug.SetOpeningSeen(opening);
        var till = world.QuestTill;
        if (ImGui.Checkbox("松土过", ref till)) world.Debug.SetQuestTill(till);
        ImGui.SameLine();
        var plant = world.QuestPlant;
        if (ImGui.Checkbox("播种过", ref plant)) world.Debug.SetQuestPlant(plant);
        ImGui.SameLine();
        var water = world.QuestWater;
        if (ImGui.Checkbox("浇水过", ref water)) world.Debug.SetQuestWater(water);
        var quest = world.QuestDone;
        if (ImGui.Checkbox("引导已结束", ref quest)) world.Debug.SetQuestDone(quest);
        var rodLabels = new[] { "未到期", "可播放", "等待商人", "等待空格", "已送达" };
        var rod = (int)world.RodGift;
        if (ImGui.Combo("钓竿赠礼", ref rod, rodLabels, rodLabels.Length))
            world.Debug.SetRodGift((RodGiftState)rod);
        ImGui.Text(world.AxeOffered ? "斧头：上架" : "斧头：未上架");
        ImGui.Text(world.DateVisible ? "日期：显示" : "日期：隐藏");
        ImGui.Text($"星期：{world.WeekdayLabel}");
        var rest = world.RestTold;
        if (ImGui.Checkbox("休息说明已听", ref rest)) world.Debug.SetRestTold(rest);
        var faint = world.FaintHintSeen;
        if (ImGui.Checkbox("晕倒提示已看", ref faint)) world.Debug.SetFaintHintSeen(faint);
        var stay = world.OpeningStay;
        if (ImGui.Checkbox("开局留船", ref stay)) world.Debug.SetOpeningStay(stay);
        var indoors = world.Indoors;
        if (ImGui.Checkbox("在室内", ref indoors)) world.Debug.SetIndoors(indoors);
        if (ImGui.Button("重播开场")) world.Debug.ReplayOpening();
        ImGui.SameLine();
        if (ImGui.Button("引导完成")) world.Debug.CompleteQuest();
        ImGui.SameLine();
        if (ImGui.Button("引导重置")) world.Debug.ResetQuest();
        if (ImGui.Button("第8天且100金")) world.Debug.PresetAxeShop();
        ImGui.End();
        _ = delta;
    }

    private static void TryLoadChineseFont()
    {
        string[] candidates =
        {
            @"C:\Windows\Fonts\msyh.ttc",
            @"C:\Windows\Fonts\simhei.ttf",
            "/System/Library/Fonts/PingFang.ttc",
            "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
            "/usr/share/fonts/truetype/wqy/wqy-microhei.ttc",
        };
        foreach (var path in candidates)
        {
            if (!File.Exists(path)) continue;
            try
            {
                var font = new FontFile { Data = File.ReadAllBytes(path) };
                ImGuiGD.ResetFonts();
                ImGuiGD.AddFont(font, 18, false, ImGui.GetIO().Fonts.GetGlyphRangesChineseSimplifiedCommon());
                ImGuiGD.RebuildFontAtlas();
                return;
            }
            catch (Exception)
            {
                ImGuiGD.ResetFonts();
                ImGuiGD.AddFontDefault();
                ImGuiGD.RebuildFontAtlas();
            }
        }
    }
}
