using Fafagame.Sim;
using Godot;

namespace Fafagame.View;

internal sealed class Props
{
    // Keep the imported scenes alive while the island rebuilds its crop and bush instances.
    private readonly Dictionary<string, PackedScene> _models = new();

    public Node3D Model(string path)
    {
        if (!_models.TryGetValue(path, out var scene))
        {
            scene = GD.Load<PackedScene>($"res://Assets/Models/{path}.glb");
            _models.Add(path, scene);
        }
        return scene.Instantiate<Node3D>();
    }

    public Node3D Tree(float salt) => Model(salt switch
    {
        < 0.45f => "Environment/env_island_tree_a",
        < 0.70f => "Environment/env_island_tree_b",
        _ => "Environment/env_island_tree_c",
    });

    public Node3D Bush(bool fruit) =>
        Model(fruit ? "Props/prop_berry_bush_full" : "Props/prop_berry_bush_empty");

    public Node3D Crop(int growth) => Model(growth switch
    {
        <= 0 => "Crops/crop_taro_s0_sprout",
        1 => "Crops/crop_taro_s1_seedling",
        2 => "Crops/crop_taro_s2_leafy",
        3 => "Crops/crop_taro_s3_budding",
        _ => "Crops/crop_taro_s4_mature",
    });

    public Node3D Plot(bool tilled, bool watered) => Model(!tilled
        ? "Environment/tile_soil_untilled"
        : watered ? "Environment/tile_soil_tilled_wet" : "Environment/tile_soil_tilled_dry");

    public Node3D Boat(out AnimationPlayer merchantAnimation)
    {
        var boat = Model("Props/prop_merchant_boat");
        var merchant = Model("Characters/npc_merchant");
        merchant.Position = new Vector3(0.435f, 0.30f, 0.03f);
        merchant.RotationDegrees = new Vector3(0, -14, 0);
        boat.AddChild(merchant);
        merchantAnimation = merchant.GetNode<AnimationPlayer>("AnimationPlayer");
        return boat;
    }

    public static (Node3D Node, ShaderMaterial Material) SelectionFrame(Color color)
    {
        var root = new Node3D { Name = "SelectionFrame" };
        var mat = Clay.Mat(color, 0.7f);
        const float span = 0.92f;
        const float thick = 0.065f;
        const float height = 0.035f;
        const float half = 0.43f;
        Vector3[] sizes =
        {
            new(span, height, thick),
            new(span, height, thick),
            new(thick, height, span),
            new(thick, height, span),
        };
        Vector3[] offsets =
        {
            new(0, 0, -half),
            new(0, 0, half),
            new(-half, 0, 0),
            new(half, 0, 0),
        };
        for (var i = 0; i < 4; i++)
        {
            root.AddChild(new MeshInstance3D
            {
                Mesh = new BoxMesh { Size = sizes[i] },
                MaterialOverride = mat,
                Position = offsets[i],
            });
        }
        return (root, mat);
    }
}

internal sealed class FarmerView
{
    private readonly AnimationPlayer _animation;
    private readonly Dictionary<string, Node3D> _items = new(StringComparer.Ordinal);
    private readonly Node3D _pack;
    private readonly Node3D _restingFloat;
    private Node3D? _held;

    public Node3D Root { get; }

    public FarmerView(Props props, ItemCatalog catalog)
    {
        Root = props.Model("Characters/char_farmer");
        _animation = Root.GetNode<AnimationPlayer>("AnimationPlayer");
        var rig = (Skeleton3D)Root.FindChild("Skeleton3D", owned: false);
        var hand = Attach(rig, "Socket_HandR");
        foreach (var def in catalog.Items)
        {
            if (!ResourceLoader.Exists($"res://Assets/Models/Held/held_{def.Id}.glb")) continue;
            var item = props.Model($"Held/held_{def.Id}");
            item.Visible = false;
            hand.AddChild(item);
            _items.Add(def.Id, item);
        }

        _restingFloat = (Node3D)_items["fishing_rod"].FindChild("RestingFloat", owned: false);
        _pack = props.Model("Held/equip_satchel");
        Attach(rig, "Socket_Back").AddChild(_pack);
    }

    // Godot imports the two empty glTF sockets as terminal bones.
    private static BoneAttachment3D Attach(Skeleton3D rig, string socket)
    {
        var attachment = new BoneAttachment3D { Name = socket };
        rig.AddChild(attachment);
        attachment.BoneName = socket;
        return attachment;
    }

    public void ShowHeld(string? id, bool equipped)
    {
        var item = id == null ? null : _items.GetValueOrDefault(id);
        if (_held != item)
        {
            if (_held != null) _held.Visible = false;
            _held = item;
            if (_held != null) _held.Visible = true;
        }
        _pack.Visible = equipped;
    }

    public void PlayAction(string name)
    {
        _animation.Play(name);
        _animation.Seek(0);
    }

    public void UpdateMotion(bool fishing, bool moving)
    {
        _restingFloat.Visible = !fishing;
        if (_animation.IsPlaying() && _animation.CurrentAnimation is "swing" or "fish_cast" or "fish_pull")
            return;
        var loop = fishing ? "fish_wait" : moving ? "walk" : "idle";
        if (_animation.CurrentAnimation != loop)
            _animation.Play(loop, 0.09);
    }
}
