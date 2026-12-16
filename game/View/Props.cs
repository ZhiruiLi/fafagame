using Godot;

namespace Fafagame.View;

public static class Props
{
    public static Node3D Farmer()
    {
        var root = new Node3D { Name = "Farmer" };
        var bob = new Node3D { Name = "Bob" };
        root.AddChild(bob);
        Clay.Ball(bob, 0.34f, Palette.Leaf, new Vector3(0, 0.46f, 0), new Vector3(1.08f, 0.78f, 0.92f));
        Clay.Ball(bob, 0.18f, Palette.Skin, new Vector3(0, 0.58f, 0.14f), new Vector3(1f, 0.85f, 0.7f));
        Clay.Ball(bob, 0.23f, Palette.Skin, new Vector3(0, 0.94f, 0));
        var hat = new Node3D { Position = new Vector3(0, 1.07f, -0.04f), RotationDegrees = new Vector3(-18, 0, 0) };
        bob.AddChild(hat);
        Clay.Cylinder(hat, 0.3f, 0.05f, Palette.Clay, Vector3.Zero);
        Clay.Ball(hat, 0.17f, Palette.Clay, new Vector3(0, 0.1f, 0), new Vector3(1f, 0.62f, 1f));
        Clay.Ball(bob, 0.042f, Palette.Ink, new Vector3(-0.08f, 0.95f, 0.185f));
        Clay.Ball(bob, 0.042f, Palette.Ink, new Vector3(0.08f, 0.95f, 0.185f));
        Clay.Ball(bob, 0.015f, Colors.White, new Vector3(-0.066f, 0.968f, 0.21f));
        Clay.Ball(bob, 0.015f, Colors.White, new Vector3(0.094f, 0.968f, 0.21f));
        Clay.Ball(bob, 0.03f, Palette.SkinShade, new Vector3(0, 0.89f, 0.22f));
        Clay.Ball(bob, 0.038f, Palette.Blush, new Vector3(-0.135f, 0.88f, 0.155f));
        Clay.Ball(bob, 0.038f, Palette.Blush, new Vector3(0.135f, 0.88f, 0.155f));
        var smile = Clay.Cylinder(bob, 0.055f, 0.02f, Palette.Ink, new Vector3(0, 0.83f, 0.18f), new Vector3(1f, 0.35f, 0.45f));
        smile.RotationDegrees = new Vector3(90, 0, 0);
        Clay.Capsule(bob, 0.07f, 0.24f, Palette.Clay, new Vector3(-0.11f, 0.16f, 0));
        Clay.Capsule(bob, 0.07f, 0.24f, Palette.Clay, new Vector3(0.11f, 0.16f, 0));
        var arm = Clay.Capsule(bob, 0.055f, 0.22f, Palette.Skin, new Vector3(-0.34f, 0.52f, 0.02f));
        arm.RotationDegrees = new Vector3(10, 0, 78);
        var hand = new Node3D { Name = "Hand", Position = new Vector3(0.3f, 0.52f, 0.06f) };
        bob.AddChild(hand);
        var armR = Clay.Capsule(hand, 0.055f, 0.2f, Palette.Skin, new Vector3(0.02f, -0.02f, 0));
        armR.RotationDegrees = new Vector3(20, 0, -50);
        var socket = new Node3D { Name = "Tool", Position = new Vector3(0.12f, -0.08f, 0.06f) };
        hand.AddChild(socket);
        socket.AddChild(Hoe());
        socket.AddChild(Can());
        socket.AddChild(Rod());
        socket.AddChild(HeldSeed());
        socket.AddChild(HeldFruit());
        socket.AddChild(HeldFish());
        socket.AddChild(HeldTaro());
        socket.AddChild(HeldBag());

        var pack = Clay.Box(bob, new Vector3(0.32f, 0.34f, 0.18f), Palette.Trunk, new Vector3(0, 0.48f, -0.25f));
        pack.Name = "EquippedPack";
        pack.Visible = false;
        Clay.Box(pack, new Vector3(0.28f, 0.08f, 0.20f), Palette.Clay, new Vector3(0, 0.12f, 0));
        return root;
    }

    public static void ShowHeld(Node3D farmer, string? iconId, bool hasPack)
    {
        var socket = farmer.FindChild("Tool", recursive: true, owned: false);
        if (socket != null)
        {
            string[] visuals = { "hoe", "can", "rod", "seed", "fruit", "fish", "taro", "bag" };
            for (var i = 0; i < socket.GetChildCount() && i < visuals.Length; i++)
                socket.GetChild<Node3D>(i).Visible = visuals[i] == iconId;
        }
        if (farmer.FindChild("EquippedPack", recursive: true, owned: false) is Node3D pack)
            pack.Visible = hasPack;
    }

    public static void AnimateSwing(Node3D farmer, float swingProgress)
    {
        if (farmer.FindChild("Hand", recursive: true, owned: false) is not Node3D hand) return;
        if (swingProgress <= 0f)
        {
            hand.RotationDegrees = Vector3.Zero;
            return;
        }
        var arc = Mathf.Sin(swingProgress * Mathf.Pi);
        hand.RotationDegrees = new Vector3(arc * 68f, 0, -arc * 22f);
    }

    public static Node3D Tree(float salt)
    {
        var root = new Node3D();
        var scale = 0.86f + salt * 0.35f;
        root.Scale = new Vector3(scale, 0.9f + salt * 0.25f, scale);
        Clay.Capsule(root, 0.09f, 0.62f, Palette.Trunk, new Vector3(0, 0.28f, 0));
        Clay.Ball(root, 0.42f, Palette.Leaf, new Vector3(0, 0.86f, 0));
        Clay.Ball(root, 0.3f, Palette.LeafDeep, new Vector3(-0.2f, 0.72f, 0.08f));
        Clay.Ball(root, 0.26f, Palette.LeafLight, new Vector3(0.18f, 1.05f, -0.06f));
        Clay.Ball(root, 0.12f, new Color("#d8efc4"), new Vector3(0.08f, 1.12f, 0.12f));
        return root;
    }

    public static Node3D Bush(bool fruit)
    {
        var root = new Node3D();
        Clay.Ball(root, 0.28f, Palette.LeafDeep, new Vector3(0, 0.26f, 0), new Vector3(1.2f, 0.75f, 1.1f));
        Clay.Ball(root, 0.2f, Palette.Leaf, new Vector3(-0.12f, 0.38f, 0.04f));
        Clay.Ball(root, 0.18f, Palette.LeafLight, new Vector3(0.14f, 0.4f, -0.02f));
        if (fruit)
        {
            Clay.Ball(root, 0.075f, Palette.Berry, new Vector3(-0.1f, 0.34f, 0.2f));
            Clay.Ball(root, 0.07f, Palette.Clay, new Vector3(0.12f, 0.36f, 0.18f));
            Clay.Ball(root, 0.065f, Palette.Berry, new Vector3(0.02f, 0.49f, 0.14f));
        }
        return root;
    }

    public static Node3D Crop(int growth)
    {
        var root = new Node3D();
        if (growth <= 0)
        {
            Clay.Ball(root, 0.045f, Palette.Sail, new Vector3(-0.07f, 0.12f, 0.02f));
            Clay.Ball(root, 0.04f, Palette.Sail, new Vector3(0.07f, 0.115f, -0.03f));
            var shootL = Clay.Ball(root, 0.06f, Palette.LeafLight, new Vector3(-0.035f, 0.17f, 0f), new Vector3(1.3f, 0.6f, 0.8f));
            shootL.RotationDegrees = new Vector3(0, 0, 28);
            var shootR = Clay.Ball(root, 0.06f, Palette.Leaf, new Vector3(0.035f, 0.17f, 0f), new Vector3(1.3f, 0.6f, 0.8f));
            shootR.RotationDegrees = new Vector3(0, 0, -28);
            return root;
        }
        var leaves = growth + 2;
        for (var i = 0; i < leaves; i++)
        {
            var angle = i * Mathf.Tau / leaves;
            var leaf = Clay.Ball(root, 0.085f + growth * 0.022f, i % 2 == 0 ? Palette.Leaf : Palette.LeafLight,
                new Vector3(Mathf.Cos(angle) * (0.07f + growth * 0.015f), 0.16f + growth * 0.075f, Mathf.Sin(angle) * (0.07f + growth * 0.015f)),
                new Vector3(1.45f, 0.48f, 0.85f));
            leaf.Rotation = new Vector3(0.55f, angle, 0);
        }
        if (growth >= 4)
        {
            Clay.Ball(root, 0.145f, Palette.Clay, new Vector3(0f, 0.16f, 0.09f), new Vector3(1.1f, 0.95f, 1.05f));
            Clay.Ball(root, 0.07f, new Color("#FFF1C9"), new Vector3(0f, 0.52f, 0f));
        }
        return root;
    }

    public static Node3D Tent()
    {
        var root = new Node3D();
        Clay.Cone(root, 0.56f, 0.76f, Palette.Sail, new Vector3(0, 0.42f, 0));
        Clay.Cone(root, 0.24f, 0.32f, Palette.Clay, new Vector3(0, 0.26f, 0.3f));
        var pole = Clay.Cylinder(root, 0.025f, 0.88f, Palette.Trunk, new Vector3(0, 0.44f, 0));
        pole.RotationDegrees = new Vector3(0, 0, 28);
        return root;
    }

    public static Node3D Boat()
    {
        var root = new Node3D { Name = "Boat" };
        Clay.Ball(root, 0.48f, Palette.Trunk, new Vector3(0, 0.18f, 0), new Vector3(1.55f, 0.45f, 0.9f));
        Clay.Ball(root, 0.34f, Palette.Dirt, new Vector3(0, 0.26f, 0), new Vector3(1.25f, 0.28f, 0.6f));
        Clay.Cylinder(root, 0.035f, 0.9f, Palette.Trunk, new Vector3(-0.18f, 0.72f, -0.05f));
        var sail = Clay.Box(root, new Vector3(0.05f, 0.48f, 0.36f), Palette.Sail, new Vector3(-0.06f, 0.76f, -0.05f));
        sail.RotationDegrees = new Vector3(0, 24, 0);

        Clay.Ball(root, 0.2f, Palette.Sea, new Vector3(0.14f, 0.44f, 0.04f), new Vector3(1.05f, 0.85f, 0.95f));
        Clay.Ball(root, 0.15f, Palette.Skin, new Vector3(0.14f, 0.7f, 0.06f));
        Clay.Cylinder(root, 0.18f, 0.05f, Palette.SeaDeep, new Vector3(0.14f, 0.82f, 0.06f));
        Clay.Ball(root, 0.13f, Palette.Sail, new Vector3(0.14f, 0.88f, 0.05f), new Vector3(1f, 0.55f, 1f));
        Clay.Ball(root, 0.028f, Palette.Ink, new Vector3(0.09f, 0.7f, 0.19f));
        Clay.Ball(root, 0.028f, Palette.Ink, new Vector3(0.19f, 0.7f, 0.19f));
        return root;
    }

    public static Node3D FishingSpot()
    {
        var root = new Node3D { Name = "FishingSpot" };
        for (var i = 0; i < 4; i++)
        {
            Clay.Box(root, new Vector3(0.68f, 0.05f, 0.16f), Palette.Trunk, new Vector3(0, 0.08f, -0.52f + i * 0.2f));
        }
        Clay.Cylinder(root, 0.045f, 0.34f, Palette.Dirt, new Vector3(-0.32f, 0.15f, -0.02f));
        Clay.Cylinder(root, 0.045f, 0.34f, Palette.Dirt, new Vector3(0.32f, 0.15f, -0.02f));
        Clay.Cylinder(root, 0.28f, 0.012f, new Color("#D8F1F5"), new Vector3(0, 0.018f, 0.28f));
        Clay.Cylinder(root, 0.16f, 0.016f, Palette.Sea, new Vector3(0, 0.022f, 0.28f));
        return root;
    }

    public static Node3D Plot(bool tilled, bool watered)
    {
        var root = new Node3D();
        if (!tilled)
        {
            Clay.Box(root, new Vector3(0.84f, 0.02f, 0.84f), new Color("#AE8E63"), new Vector3(0, 0.036f, 0));
            Clay.Ball(root, 0.035f, Palette.Sand, new Vector3(-0.3f, 0.05f, 0.28f), new Vector3(1.2f, 0.6f, 1f));
            Clay.Ball(root, 0.028f, Palette.Sand, new Vector3(0.28f, 0.05f, -0.26f), new Vector3(1f, 0.6f, 1.2f));
            return root;
        }
        var baseColor = watered ? Palette.DirtWet : Palette.Dirt;
        var ridgeColor = watered ? new Color("#49352A") : new Color("#774A30");
        Clay.Cylinder(root, 0.44f, 0.08f, baseColor, new Vector3(0, 0.055f, 0));
        for (var i = -1; i <= 1; i++)
        {
            var ridge = Clay.Box(root, new Vector3(0.62f, 0.042f, 0.11f), ridgeColor, new Vector3(0, 0.095f, i * 0.18f));
            ridge.Scale = new Vector3(1f - Mathf.Abs(i) * 0.08f, 1f, 1f);
        }
        if (watered)
        {
            Clay.Ball(root, 0.036f, Palette.Sea, new Vector3(-0.16f, 0.115f, 0.08f), new Vector3(1.2f, 0.5f, 1.2f));
            Clay.Ball(root, 0.03f, Palette.Sea, new Vector3(0.18f, 0.115f, -0.09f), new Vector3(1.1f, 0.5f, 1.1f));
        }
        return root;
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

    private static Node3D Hoe()
    {
        var root = new Node3D { Name = "Hoe" };
        var handle = Clay.Cylinder(root, 0.02f, 0.55f, Palette.Trunk, new Vector3(0, 0.2f, 0));
        handle.RotationDegrees = new Vector3(0, 0, 20);
        Clay.Box(root, new Vector3(0.16f, 0.04f, 0.08f), Palette.Ink, new Vector3(0.08f, 0.42f, 0));
        return root;
    }

    private static Node3D Can()
    {
        var root = new Node3D { Name = "Can", Visible = false };
        Clay.Ball(root, 0.09f, Palette.Sea, new Vector3(0, 0.12f, 0), new Vector3(1f, 1.1f, 0.8f));
        var spout = Clay.Cylinder(root, 0.02f, 0.16f, Palette.SeaDeep, new Vector3(0.1f, 0.18f, 0));
        spout.RotationDegrees = new Vector3(0, 0, 70);
        return root;
    }

    private static Node3D Rod()
    {
        var root = new Node3D { Name = "Rod", Visible = false };
        var pole = Clay.Cylinder(root, 0.012f, 0.7f, Palette.Trunk, new Vector3(0.05f, 0.28f, 0));
        pole.RotationDegrees = new Vector3(0, 0, 28);
        return root;
    }

    private static Node3D HeldSeed()
    {
        var root = new Node3D { Name = "HeldSeed", Visible = false };
        Clay.Ball(root, 0.08f, new Color("#C89B68"), new Vector3(0.02f, 0.08f, 0.02f), new Vector3(1f, 1.15f, 0.85f));
        Clay.Ball(root, 0.042f, Palette.LeafLight, new Vector3(0.02f, 0.17f, 0.02f));
        return root;
    }

    private static Node3D HeldFruit()
    {
        var root = new Node3D { Name = "HeldFruit", Visible = false };
        Clay.Ball(root, 0.08f, Palette.Berry, new Vector3(0.02f, 0.08f, 0.02f));
        Clay.Ball(root, 0.032f, Palette.Leaf, new Vector3(0.02f, 0.15f, 0.02f));
        return root;
    }

    private static Node3D HeldFish()
    {
        var root = new Node3D { Name = "HeldFish", Visible = false };
        Clay.Ball(root, 0.075f, Palette.Sea, new Vector3(0.02f, 0.09f, 0.02f), new Vector3(0.8f, 1.4f, 0.6f));
        Clay.Ball(root, 0.045f, Palette.SeaDeep, new Vector3(0.02f, 0.19f, 0.02f), new Vector3(1.1f, 0.7f, 0.5f));
        return root;
    }

    private static Node3D HeldTaro()
    {
        var root = new Node3D { Name = "HeldTaro", Visible = false };
        Clay.Ball(root, 0.085f, Palette.Clay, new Vector3(0.02f, 0.09f, 0.02f), new Vector3(1f, 1.2f, 1f));
        Clay.Ball(root, 0.045f, Palette.Leaf, new Vector3(0.02f, 0.18f, 0.02f));
        return root;
    }

    private static Node3D HeldBag()
    {
        var root = new Node3D { Name = "HeldBag", Visible = false };
        Clay.Box(root, new Vector3(0.16f, 0.16f, 0.11f), Palette.Trunk, new Vector3(0.02f, 0.09f, 0.02f));
        Clay.Box(root, new Vector3(0.14f, 0.04f, 0.12f), Palette.Clay, new Vector3(0.02f, 0.15f, 0.02f));
        return root;
    }
}
