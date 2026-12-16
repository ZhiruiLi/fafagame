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
        Clay.Cylinder(bob, 0.3f, 0.05f, Palette.Clay, new Vector3(0, 1.1f, 0));
        Clay.Ball(bob, 0.17f, Palette.Clay, new Vector3(0, 1.2f, 0), new Vector3(1f, 0.62f, 1f));
        Clay.Ball(bob, 0.038f, Palette.Ink, new Vector3(-0.075f, 0.96f, 0.17f));
        Clay.Ball(bob, 0.038f, Palette.Ink, new Vector3(0.075f, 0.96f, 0.17f));
        Clay.Ball(bob, 0.014f, Colors.White, new Vector3(-0.062f, 0.975f, 0.195f));
        Clay.Ball(bob, 0.014f, Colors.White, new Vector3(0.088f, 0.975f, 0.195f));
        Clay.Ball(bob, 0.028f, Palette.SkinShade, new Vector3(0, 0.9f, 0.21f));
        Clay.Ball(bob, 0.034f, Palette.Blush, new Vector3(-0.13f, 0.88f, 0.14f));
        Clay.Ball(bob, 0.034f, Palette.Blush, new Vector3(0.13f, 0.88f, 0.14f));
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
        return root;
    }

    public static void ShowTool(Node3D farmer, int tool)
    {
        var socket = farmer.FindChild("Tool", recursive: true, owned: false);
        if (socket == null) return;
        for (var i = 0; i < socket.GetChildCount(); i++)
            socket.GetChild<Node3D>(i).Visible = i == tool;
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
            Clay.Ball(root, 0.07f, Palette.Berry, new Vector3(-0.08f, 0.32f, 0.18f));
            Clay.Ball(root, 0.06f, Palette.Clay, new Vector3(0.12f, 0.36f, 0.16f));
            Clay.Ball(root, 0.055f, Palette.Berry, new Vector3(0.02f, 0.48f, 0.12f));
        }
        return root;
    }

    public static Node3D Crop(int growth)
    {
        var root = new Node3D();
        if (growth <= 0)
        {
            Clay.Ball(root, 0.06f, Palette.LeafLight, new Vector3(0, 0.08f, 0));
            return root;
        }
        var leaves = growth + 1;
        for (var i = 0; i < leaves; i++)
        {
            var angle = i * Mathf.Tau / leaves;
            var leaf = Clay.Ball(root, 0.08f + growth * 0.02f, i % 2 == 0 ? Palette.Leaf : Palette.LeafLight,
                new Vector3(Mathf.Cos(angle) * 0.08f, 0.12f + growth * 0.08f, Mathf.Sin(angle) * 0.08f),
                new Vector3(1.4f, 0.45f, 0.8f));
            leaf.Rotation = new Vector3(0.6f, angle, 0);
        }
        if (growth >= 4)
            Clay.Ball(root, 0.1f, Palette.Clay, new Vector3(0.06f, 0.08f, 0.08f));
        return root;
    }

    public static Node3D Tent()
    {
        var root = new Node3D();
        Clay.Cone(root, 0.55f, 0.72f, Palette.Sail, new Vector3(0, 0.42f, 0));
        Clay.Cone(root, 0.22f, 0.28f, Palette.Clay, new Vector3(0, 0.28f, 0.28f));
        var pole = Clay.Cylinder(root, 0.025f, 0.85f, Palette.Trunk, new Vector3(0, 0.42f, 0));
        pole.RotationDegrees = new Vector3(0, 0, 28);
        return root;
    }

    public static Node3D Boat()
    {
        var root = new Node3D { Name = "Boat" };
        Clay.Ball(root, 0.46f, Palette.Trunk, new Vector3(0, 0.18f, 0), new Vector3(1.5f, 0.45f, 0.85f));
        Clay.Ball(root, 0.32f, Palette.Dirt, new Vector3(0, 0.26f, 0), new Vector3(1.2f, 0.28f, 0.55f));
        Clay.Cylinder(root, 0.035f, 0.85f, Palette.Trunk, new Vector3(0, 0.7f, 0));
        var sail = Clay.Box(root, new Vector3(0.05f, 0.48f, 0.36f), Palette.Sail, new Vector3(0.12f, 0.72f, 0));
        sail.RotationDegrees = new Vector3(0, 18, 0);
        Clay.Ball(root, 0.08f, Palette.Clay, new Vector3(0, 1.12f, 0));
        return root;
    }

    public static Node3D Plot(bool watered)
    {
        var root = new Node3D();
        Clay.Cylinder(root, 0.42f, 0.08f, watered ? Palette.DirtWet : Palette.Dirt, new Vector3(0, 0.04f, 0));
        return root;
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
}
