# Shadow Forge — Project Eclipse Mod Workshop

> 🌐 **Idioma / Language:** **English** · [Português (Brasil)](README.pt-BR.md)

**Shadow Forge** is a browser-based 3D workshop, `.OBJ → .XML` converter, hitbox inspector, and `.zip` mod packager built for **Project Eclipse** (*Shadow Fight 2*). It replaces manual XML coordinate editing with visual Blender-style 3D alignment, automated skeletal rigging, and one-click mod validation.

---

## Table of Contents

1. [About Shadow Forge (How It Works & Algorithms)](#about-shadow-forge)
2. [Before Anything (Library Setup & Current Limitations)](#before-anything)
3. [Step-by-Step: Creating Your First Weapon](#step-by-step-creating-your-first-weapon)
4. [Blender-Style 3D Controls Cheat Sheet](#blender-style-3d-controls)
5. [Running Locally or Portable Offline HTML](#running-locally-or-portable-html)

---

## About Shadow Forge

Project Eclipse models are physics-rigged XML scenes (`<Scene>`) rather than raw static meshes. Every vertex is defined as a **`MacroNode`** anchored to four non-coplanar skeleton nodes via **Linear Coordinate Combinations (`LCC1`–`LCC4`)**, connected by structural **`Edge`** segments, rendered via **`Triangle`** figures, and dealt damage through **`AttackEdge`** combat lines.

### Core Algorithms Used Under the Hood

- **4×4 Affine `LCC` Rigging Solver (`solve4x4` via Gaussian Elimination):** For every mesh vertex, Shadow Forge builds a 4-anchor basis from `skeleton.xml` (such as `Weapon-Node1_1..4_1` for weapons or bone/head tetrahedra for helms and armor) and solves the exact linear combination weights `LCC1..LCC4` (`Σ LCC_i = 1`). Moving a vertex or `AttackEdge` later automatically recalculates its `LCC` weights so the model never detaches during in-game animations.
- **PCA Spine Orientation & Gram-Schmidt Basis Alignment:** When converting a Blender `.OBJ`, the **Auto-fit** pipeline computes the covariance matrix / Principal Component Analysis (PCA) of your vertices to detect the weapon's main blade axis, automatically identifies the handle grip vs. tip (configurable with **Flip tip** or **Pick grip vertex**), and constructs an orthonormal hand basis to snap and scale the weapon cleanly to the fighter's hand.
- **Local vs. Global Precision Transforms:** Supports both **Local** rotations along the aligned weapon frame (`Roll` around blade spine, `Pitch` tilt, `Yaw` lateral) and **Global** world `X / Y / Z` Euler rotations, alongside camera-projected **Move 3D (`G`)** dragging and signed decimal micro-steppers.
- **Nearest-Bone & Per-Part Auto-Skinning:** For **Articulated Weapons**, **Helms**, and **Armor**, Shadow Forge supports multi-object `.OBJ` part assignment (`o` / `g` tags or multi-file import) as well as automatic nearest-segment bone skinning across all `skeleton.xml` limbs.
- **Automated Mod Auditing & `.ZIP` Packaging:** Generates `mod.toml`, `weapons/weapons.json`, `assets/models/*.xml`, and shop icons (`assets/textures/*.png`), running strict validation before packaging.

---

## Before Anything

> **Tip:** You can clone/download the entire repository to run with Node.js, or download only the standalone offline HTML file: [`public/shadow_forge_portable.html`](public/shadow_forge_portable.html).

### 1. Prepare Your Gymnast XML Library (Mandatory First Step)

Shadow Forge runs offline in your browser and does **not** ship copyrighted game assets. Before creating or converting a model, extract or gather from your Project Eclipse / Gymnast workspace:

1. **`Shadow Fight 2 Assets`** — Required to get the original base-game **`.xml`** models and Gymnast files.
   - **Download it here:** [Gymnast Tool Suite — Download Shadow Fight 2 Assets](https://github.com/FlipThoseTitle/Gymnast-Tool-Suite/wiki/Installation)
2. **`skeleton.xml`** — Required so the converter knows where `Weapon-Node1..4` and body bones sit in 3D space.
3. **Reference `.xml` files (recommended)** — Existing weapons, helms, or armor XMLs (`weapon_katana.xml`, etc.) used as **3D visual guides** in the viewport and as subtype/physics templates.

Once loaded in the **Library** tab, everything is saved automatically in your browser's `IndexedDB`. You can also click **Download HTML with Embedded Library** to bake your `skeleton.xml` and references directly into a portable single-file `.html` app.

![Gymnast Library Setup](docs/screenshots/01_library_setup.png)

### 2. Current Limitations

Keep these engine & tool boundaries in mind before starting:

- **Moves & Animations Stay in Gymnast:** Shadow Forge creates and rigs static/articulated 3D item XMLs (`MacroNode`, `Edge`, `Triangle`, `AttackEdge`) and `weapons.json` entries. Custom combat animations and `moves` timelines must still be authored in **Gymnast Tool Suite**.
- **No `.MTL` / UV Texture Rendering:** Project Eclipse weapon XMLs render shaded triangles (`Figure`) and use a separate `.PNG` solely for the **Shop Icon**. UV maps or `.mtl` materials exported from Blender are ignored.
- **Helms & Armor Are Not Added to `weapons.json`:** `weapons/weapons.json` is strictly for weapons. When converting a **Helm** or **Armor**, use **Save to .ZIP (`assets/models/...`)** (or download the `.xml`) and register it in your mod's `sf2.items` script.
- **Single-Part Mesh vs. Multi-Part Articulation:** For multi-segment weapons (nunchaku, flails, kusarigama) or articulated armor, separate parts inside Blender using objects/groups (`o` / `g`) or import multiple `.obj` files, then bind each part to its matching bone or Reference XML anchor group.

---

## Step-by-Step: Creating Your First Weapon

### Step 1 — Load `skeleton.xml` and Reference XMLs in the Library

1. Open the **Library** tab in the navigation bar.
2. Click **Select XML Folder** (to scan your whole Gymnast folder at once) or **Add XML(s)** to pick individual files.
3. Verify the green **Default Skeleton (`skeleton.xml`)** card confirms your rig is active, and check that your reference XMLs appear under **Reference XMLs** (searchable by name, subtype, folder, or `WEAPON_*` prefix).

*(See the screenshot in [Before Anything](#before-anything) above.)*

---

### Step 2 — Import Your `.OBJ` in the OBJ Converter

1. Switch to the **OBJ Converter** tab.
2. Choose **Rigid Weapon** (or **Articulated Weapon**, **Helm / Headgear**, **Armor** depending on your item).
3. Enter a clean **XML Node ID / Prefix** (e.g., `shadow_katana`).
4. Click **Select `.OBJ`** and load your exported Blender model.
   - Export tip from Blender: triangulating or keeping clean quads/faces works automatically; set **Blender Up Axis** (`Y Up` or `Z Up`) to match your Blender export settings.
5. *(Recommended)* Under **Reference XML**, search and select an existing weapon (e.g., `weapon_katana`) so you can compare size and grip angle directly inside the 3D viewport.

![OBJ Converter Files and Mode Selection](docs/screenshots/02_obj_converter_files.png)

---

### Step 3 — Align Position, Rotation & Draw Attack Edges in 3D

Scroll to the interactive **3D Preview & Transform (N)** panel:

1. Toggle **Grid**, **Skeleton**, **Ref. 3D**, and **Axes** in the top toolbar to see your weapon next to the reference model and fighter rig.
2. Use the right-side **Position, Scale & Axis** panel (`N` key toggles it) to fine-tune placement:
   - Toggle **Auto-fit to hand grip** and adjust **Target length (units)** / **Fine scale (%)**.
   - Use **Precision Position (`X / Y / Z`)** (`-10`, `-1`, `-0.2`, `+0.2`, `+1`, `+10`) or press **`G` (`Move 3D`)** to drag the weapon directly in 3D (`Shift` = micro-step).
   - Use **Precision Rotation (`°`)** in **Local** (`Roll / Pitch / Yaw`) or **Global** (`X / Y / Z`) mode, or click **Rotate 3D** in the toolbar to drag-rotate on canvas.
   - Optionally click **Pick grip vertex** under **Grip & Attack Edges** and click the handle vertex in 3D to lock the exact hand origin.
3. **Draw Hitboxes (`Attack Edges`)** — Weapons deal zero damage without at least one `AttackEdge`:
   - Click **Draw Attack Edges**, click pairs of vertices along the cutting edge (e.g., guard → mid-blade → tip), then click **Done Drawing Edges** (or import a line-only mesh via **Lines OBJ**).
4. Wait for the green status banner (`XML built successfully ... Max LCC: ±...`) and click **Create new weapon in mod**.

![3D Alignment, Precision Panel, and Attack Edges](docs/screenshots/03_obj_3d_align.png)

---

### Step 4 — Inspect Hitboxes in the 3D Model Tab

Creating the weapon automatically opens the **3D Model** tab:

- Verify your orange **Attack Edges** (`A` → `B`) sit cleanly along the blade on the 3D floor grid.
- Click any orange edge (or select it in **Attack Edge Inspector** on the right) to fine-tune **Point A** / **Point B** coordinates, `Radius`, `Margin1`, `Margin2`, or `Force`—all `LCC` weights recalculate automatically when you click **Apply Coordinates (Recalculate LCC)**.

![3D Model and Attack Edge Inspector](docs/screenshots/04_model3d_editor.png)

---

### Step 5 — Configure Shop Stats & Icon

1. Open the **Weapons & Shop** tab.
2. Set the **Shop Display Name** (e.g., `Shadow Katana`), **Official Subtype (moveset)** (`Katana`, `Knives`, `TwoHanded`, etc.), **Shop Level** (`1` lets you test immediately in a fresh save), **Price**, **Currency** (`Coins` / `Gems`), and optional **Damage**.
3. Click **Choose PNG** to attach a shop icon (`assets/textures/<id>_icon.png`).
4. Confirm **3D Model Status** displays green (`XML validated: MacroNodes and Edges are synced`).

![Weapons and Shop Configuration](docs/screenshots/05_weapons_shop.png)

---

### Step 6 — Run Diagnostics & Export the `.ZIP` Mod

1. Open the **Package Identity** section at the bottom of the left sidebar and set your **Mod ID** (e.g., `creator.shadow_katana`), **Name**, and **Version**.
2. Open the **Diagnostics** tab and verify **Critical errors = 0** (you can also inspect generated files in the **Files** tab).
3. Click **Export Mod (.zip)** in the top-right corner. Your ready-to-play Project Eclipse `.zip` downloads immediately!

![Mod Diagnostics Ready to Export](docs/screenshots/06_diagnostics_export.png)

---

## Blender-Style 3D Controls

| Input / Shortcut | Action |
| :--- | :--- |
| **Middle Mouse Drag** (or Left Drag in *Camera* mode) | Orbit 3D camera |
| **`Shift` + Middle Drag** or **Right Drag** | Pan view |
| **Mouse Wheel** or **`Ctrl` + Middle Drag** | Zoom in / out |
| **`1` / `3` / `7`** (or toolbar buttons) | Front / Side / Top orthographic alignment |
| **`5`** | Toggle Perspective / Orthographic |
| **`.` / `Home`** | Reset camera view |
| **`G`** | Toggle **Move 3D** drag mode (`Shift` while dragging = micro-step) |
| **`N`** | Show / hide the embedded **Position, Scale & Axis** panel |
| **`Esc`** | Return from Move / Rotate / Draw mode back to Camera mode |

---

## Noje.js version is deprecated, use HTML version instead or you can clone the repository and make your own changes.
## Running Locally or Portable HTML

```bash
# Run development server (port 3000)
npm install
npm run dev

# Build single-file portable HTML (outputs to public/shadow_forge_portable.html)
npm run build:html
```

You can also download the pre-built single-file HTML directly inside the app via **Download portable .HTML** (bottom of the left sidebar) or **Download HTML with Embedded Library** (in the **Library** tab) to share or run offline anywhere without Node.js.
