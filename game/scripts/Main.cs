using Godot;

namespace Fafagame;

public partial class Main : Node
{
    public override void _Ready()
    {
        GD.Print("fafagame: main scene ready.");
        GetNode<Label>("Label").Text = "Hello from Godot + C#!";
    }
}
