import { create } from 'zustand';
import type { ProjectData, Character, Environment, Variable, Scene, ArcNode, ArcConnection, NodeType, NodeData, VariableType } from '../types/project.ts';

interface ProjectState {
  // Store Data
  project: ProjectData;
  selectedNodeId: string | null;
  activeSceneId: string;
  
  // History Stacks
  past: ProjectData[];
  future: ProjectData[];

  // Actions
  loadProject: (project: ProjectData) => void;
  loadProjectFromApi: (project: ProjectData) => void;
  newProject: () => void;
  updateProjectMeta: (title: string, description: string) => void;
  setEntryNode: (nodeId: string | null) => void;
  setSelectedNodeId: (nodeId: string | null) => void;
  setActiveSceneId: (sceneId: string) => void;

  // Character Actions
  addCharacter: (name: string) => boolean;
  updateCharacter: (id: string, name: string, portraits: string[], customProperties?: Record<string, string>) => boolean;
  deleteCharacter: (id: string) => void;

  // Environment Actions
  addEnvironment: (name: string) => boolean;
  updateEnvironment: (id: string, name: string, description: string, imagePath?: string, customProperties?: Record<string, string>) => boolean;
  deleteEnvironment: (id: string) => void;

  // Variable Actions
  addVariable: (name: string, type: VariableType, value: boolean | number | string) => boolean;
  updateVariable: (id: string, name: string, type: VariableType, value: boolean | number | string) => boolean;
  deleteVariable: (id: string) => void;

  // Scene Actions
  addScene: (name: string, color?: string) => boolean;
  updateScene: (id: string, name: string, color?: string) => boolean;
  deleteScene: (id: string) => void;

  // Node Actions
  addNode: (type: NodeType, x: number, y: number) => string;
  updateNodeData: (id: string, data: Partial<NodeData>) => void;
  updateNodePosition: (id: string, x: number, y: number) => void;
  commitNodePosition: (id: string, x: number, y: number) => void; // BUG-03: undo-safe drag commit
  deleteNode: (id: string) => void;
  deleteNodes: (ids: string[]) => void; // EDGE-08: atomic bulk delete

  // Connection Actions
  addConnection: (fromNode: string, fromSlot: string, toNode: string, toSlot: string) => void;
  deleteConnection: (id: string) => void;
  deleteConnections: (ids: string[]) => void; // EDGE-07: atomic bulk delete

  // Asset Actions
  addAsset: (path: string) => void;
  deleteAsset: (path: string) => void;

  // Undo / Redo Actions
  undo: () => void;
  redo: () => void;
}

const initialProject: ProjectData = {
  title: "Untitled Narrative",
  description: "A branching story created in ArcSmith",
  entryNodeId: null,
  characters: {
    "alistair": {
      id: "alistair",
      name: "Alistair",
      portraits: ["assets/alistair.png"],
      customProperties: {
        "class": "Mage",
        "affinity": "Arcane"
      }
    }
  },
  environments: {
    "whispering_ruins": {
      id: "whispering_ruins",
      name: "Whispering Ruins",
      description: "An ancient site crackling with unstable ley energy.",
      customProperties: {}
    }
  },
  variables: {
    "has_key": {
      id: "has_key",
      name: "has_key",
      type: "bool",
      value: true
    }
  },
  scenes: {
    "default": { id: "default", name: "Main Story", color: "#8b5cf6" }
  },
  nodes: {},
  connections: [],
  assets: ["assets/alistair.png"]
};

// Unique ID Generator with collision detection (EDGE-05)
const generateId = (existingIds?: Set<string>): string => {
  let id: string;
  do {
    id = Math.random().toString(36).substring(2, 9);
  } while (existingIds && existingIds.has(id));
  return id;
};

export const useProjectStore = create<ProjectState>((set, get) => {
  // Helper to commit current state to history, capped at 100 entries (IMPROVEMENT-02)
  const commit = (nextProject: ProjectData) => {
    set((state) => ({
      past: [...state.past, state.project].slice(-100),
      future: [],
      project: nextProject
    }));
  };

  return {
    project: initialProject,
    selectedNodeId: null,
    activeSceneId: "default",
    past: [],
    future: [],

    loadProject: (project) => {
      // Sanitize characters to ensure portraits and customProperties are defined
      const sanitizedCharacters: Record<string, Character> = {};
      if (project.characters) {
        Object.entries(project.characters).forEach(([id, char]) => {
          sanitizedCharacters[id] = {
            ...char,
            portraits: char.portraits || [],
            customProperties: char.customProperties || {}
          };
        });
      }

      // Sanitize environments to ensure description and customProperties are defined
      const sanitizedEnvironments: Record<string, Environment> = {};
      if (project.environments) {
        Object.entries(project.environments).forEach(([id, env]) => {
          sanitizedEnvironments[id] = {
            ...env,
            description: env.description || "",
            customProperties: env.customProperties || {}
          };
        });
      }

      // Sanitize nodes to ensure data is defined
      const sanitizedNodes: Record<string, ArcNode> = {};
      if (project.nodes) {
        Object.entries(project.nodes).forEach(([id, node]) => {
          sanitizedNodes[id] = {
            ...node,
            data: node.data || { title: `${node.type?.toUpperCase() || "NODE"} Node` }
          };
        });
      }

      // Ensure both source and target exist, and only one outgoing connection per slot
      const seenSlots = new Set<string>();
      const rawConnections = (project.connections || []);
      const sanitizedConnections = rawConnections
        .filter((c) => sanitizedNodes[c.fromNode] && sanitizedNodes[c.toNode])
        .reverse()
        .filter((c) => {
          const key = `${c.fromNode}_${c.fromSlot}`;
          if (seenSlots.has(key)) return false;
          seenSlots.add(key);
          return true;
        })
        .reverse();

      // Warn user if connections were silently dropped (EDGE-09)
      const droppedCount = rawConnections.length - sanitizedConnections.length;
      if (droppedCount > 0) {
        console.warn(`[ArcSmith] ${droppedCount} connection(s) were removed because their source or target nodes are missing. The project file may be from an older or corrupt save.`);
      }

      const sanitized: ProjectData = {
        title: project.title || "Untitled Narrative",
        description: project.description || "",
        entryNodeId: project.entryNodeId || null,
        scenes: project.scenes || {},
        nodes: sanitizedNodes,
        connections: sanitizedConnections,
        characters: sanitizedCharacters,
        environments: sanitizedEnvironments,
        variables: project.variables || {},
        assets: project.assets || []
      };
      set({
        project: sanitized,
        selectedNodeId: null,
        activeSceneId: Object.keys(sanitized.scenes)[0] || "default",
        past: [],
        future: []
      });
    },

    loadProjectFromApi: (project) => {
      const sanitizedCharacters: Record<string, Character> = {};
      if (project.characters) {
        Object.entries(project.characters).forEach(([id, char]) => {
          sanitizedCharacters[id] = {
            ...char,
            portraits: char.portraits || [],
            customProperties: char.customProperties || {}
          };
        });
      }

      const sanitizedEnvironments: Record<string, Environment> = {};
      if (project.environments) {
        Object.entries(project.environments).forEach(([id, env]) => {
          sanitizedEnvironments[id] = {
            ...env,
            description: env.description || "",
            customProperties: env.customProperties || {}
          };
        });
      }

      const sanitizedNodes: Record<string, ArcNode> = {};
      if (project.nodes) {
        Object.entries(project.nodes).forEach(([id, node]) => {
          sanitizedNodes[id] = {
            ...node,
            data: node.data || { title: `${node.type?.toUpperCase() || "NODE"} Node` }
          };
        });
      }

      const nodesSource = project.nodes ? sanitizedNodes : get().project.nodes;
      
      // Ensure both source and target exist, and only one outgoing connection per slot
      const seenSlots = new Set<string>();
      const sanitizedConnections = (project.connections || get().project.connections)
        .filter((c) => nodesSource[c.fromNode] && nodesSource[c.toNode])
        .reverse()
        .filter((c) => {
          const key = `${c.fromNode}_${c.fromSlot}`;
          if (seenSlots.has(key)) return false;
          seenSlots.add(key);
          return true;
        })
        .reverse();

      const sanitized: ProjectData = {
        title: project.title || get().project.title,
        description: project.description || get().project.description,
        entryNodeId: project.entryNodeId !== undefined ? project.entryNodeId : get().project.entryNodeId,
        scenes: project.scenes || get().project.scenes,
        nodes: nodesSource,
        connections: sanitizedConnections,
        characters: project.characters ? sanitizedCharacters : get().project.characters,
        environments: project.environments ? sanitizedEnvironments : get().project.environments,
        variables: project.variables || get().project.variables,
        assets: project.assets || get().project.assets
      };

      commit(sanitized);

      if (get().selectedNodeId && !sanitized.nodes[get().selectedNodeId as string]) {
        set({ selectedNodeId: null });
      }

      if (!sanitized.scenes[get().activeSceneId]) {
        set({ activeSceneId: Object.keys(sanitized.scenes)[0] || "default" });
      }
    },

    newProject: () => {
      set({
        project: {
          ...initialProject,
          scenes: {
            "default": { id: "default", name: "Main Story", color: "#8b5cf6" }
          }
        },
        selectedNodeId: null,
        activeSceneId: "default",
        past: [],
        future: []
      });
    },

    updateProjectMeta: (title, description) => {
      commit({
        ...get().project,
        title,
        description
      });
    },

    setEntryNode: (nodeId) => {
      commit({
        ...get().project,
        entryNodeId: nodeId
      });
    },

    setSelectedNodeId: (nodeId) => {
      set({ selectedNodeId: nodeId });
    },

    setActiveSceneId: (sceneId) => {
      set({ activeSceneId: sceneId });
    },

    // --- Character Actions ---
    addCharacter: (name) => {
      const nameExists = Object.values(get().project.characters).some(
        (c) => c.name.trim().toLowerCase() === name.trim().toLowerCase()
      );
      if (nameExists) return false;

      const id = generateId();
      const newChar: Character = { id, name: name.trim(), portraits: [], customProperties: {} };
      commit({
        ...get().project,
        characters: { ...get().project.characters, [id]: newChar }
      });
      return true;
    },

    updateCharacter: (id, name, portraits, customProperties) => {
      const nameExists = Object.values(get().project.characters).some(
        (c) => c.id !== id && c.name.trim().toLowerCase() === name.trim().toLowerCase()
      );
      if (nameExists) return false;

      const characters = { ...get().project.characters };
      if (characters[id]) {
        characters[id] = { 
          ...characters[id], 
          name: name.trim(), 
          portraits, 
          customProperties: customProperties || characters[id].customProperties || {} 
        };
        commit({ ...get().project, characters });
        return true;
      }
      return false;
    },

    deleteCharacter: (id) => {
      const characters = { ...get().project.characters };
      delete characters[id];

      // Remove character reference from nodes
      const nodes = { ...get().project.nodes };
      Object.keys(nodes).forEach((nodeId) => {
        if (nodes[nodeId].data.characterId === id) {
          nodes[nodeId] = {
            ...nodes[nodeId],
            data: { ...nodes[nodeId].data, characterId: undefined, portrait: undefined }
          };
        }
      });

      commit({ ...get().project, characters, nodes });
    },

    // --- Environment Actions ---
    addEnvironment: (name) => {
      const nameExists = Object.values(get().project.environments).some(
        (e) => e.name.trim().toLowerCase() === name.trim().toLowerCase()
      );
      if (nameExists) return false;

      const id = generateId();
      const newEnv: Environment = { 
        id, 
        name: name.trim(), 
        description: "", 
        customProperties: {} 
      };
      commit({
        ...get().project,
        environments: { ...get().project.environments, [id]: newEnv }
      });
      return true;
    },

    updateEnvironment: (id, name, description, imagePath, customProperties) => {
      const nameExists = Object.values(get().project.environments).some(
        (e) => e.id !== id && e.name.trim().toLowerCase() === name.trim().toLowerCase()
      );
      if (nameExists) return false;

      const environments = { ...get().project.environments };
      if (environments[id]) {
        environments[id] = { 
          id, 
          name: name.trim(), 
          description, 
          imagePath, 
          customProperties: customProperties || environments[id].customProperties || {} 
        };
        commit({ ...get().project, environments });
        return true;
      }
      return false;
    },

    deleteEnvironment: (id) => {
      const environments = { ...get().project.environments };
      delete environments[id];

      // Remove environment reference from nodes
      const nodes = { ...get().project.nodes };
      Object.keys(nodes).forEach((nodeId) => {
        if (nodes[nodeId].data.environmentId === id) {
          nodes[nodeId] = {
            ...nodes[nodeId],
            data: { ...nodes[nodeId].data, environmentId: undefined }
          };
        }
      });

      commit({ ...get().project, environments, nodes });
    },

    // --- Variable Actions ---
    addVariable: (name, type, value) => {
      const nameExists = Object.values(get().project.variables).some(
        (v) => v.name.trim().toLowerCase() === name.trim().toLowerCase()
      );
      if (nameExists) return false;

      const id = generateId();
      const newVar: Variable = { id, name: name.trim(), type, value };
      commit({
        ...get().project,
        variables: { ...get().project.variables, [id]: newVar }
      });
      return true;
    },

    updateVariable: (id, name, type, value) => {
      const nameExists = Object.values(get().project.variables).some(
        (v) => v.id !== id && v.name.trim().toLowerCase() === name.trim().toLowerCase()
      );
      if (nameExists) return false;

      const variables = { ...get().project.variables };
      if (variables[id]) {
        const typeChanged = variables[id].type !== type;
        variables[id] = { id, name: name.trim(), type, value };
        
        // Reset node condition checks and mutations if variable type changed
        const nodes = { ...get().project.nodes };
        if (typeChanged) {
          Object.keys(nodes).forEach((nodeId) => {
            if (nodes[nodeId].data.variableId === id) {
              if (nodes[nodeId].type === 'condition') {
                nodes[nodeId] = {
                  ...nodes[nodeId],
                  data: {
                    ...nodes[nodeId].data,
                    conditionOperator: '==',
                    conditionValue: type === 'bool' ? true : type === 'int' ? 0 : ''
                  }
                };
              } else if (nodes[nodeId].type === 'set') {
                nodes[nodeId] = {
                  ...nodes[nodeId],
                  data: {
                    ...nodes[nodeId].data,
                    setOperator: '=',
                    setValue: type === 'bool' ? true : type === 'int' ? 0 : ''
                  }
                };
              }
            }
          });
        }

        commit({ ...get().project, variables, nodes });
        return true;
      }
      return false;
    },

    deleteVariable: (id) => {
      const variables = { ...get().project.variables };
      delete variables[id];

      // Clean node variable references
      const nodes = { ...get().project.nodes };
      Object.keys(nodes).forEach((nodeId) => {
        if (nodes[nodeId].data.variableId === id) {
          nodes[nodeId] = {
            ...nodes[nodeId],
            data: { ...nodes[nodeId].data, variableId: undefined }
          };
        }
      });

      commit({ ...get().project, variables, nodes });
    },

    // --- Scene Actions ---
    addScene: (name, color = "#8b5cf6") => {
      const nameExists = Object.values(get().project.scenes).some(
        (s) => s.name.trim().toLowerCase() === name.trim().toLowerCase()
      );
      if (nameExists) return false;

      const id = generateId();
      const newScene: Scene = { id, name: name.trim(), color };
      commit({
        ...get().project,
        scenes: { ...get().project.scenes, [id]: newScene }
      });
      set({ activeSceneId: id });
      return true;
    },

    updateScene: (id, name, color) => {
      const nameExists = Object.values(get().project.scenes).some(
        (s) => s.id !== id && s.name.trim().toLowerCase() === name.trim().toLowerCase()
      );
      if (nameExists) return false;

      const scenes = { ...get().project.scenes };
      if (scenes[id]) {
        scenes[id] = { ...scenes[id], name: name.trim(), color };
        commit({ ...get().project, scenes });
        return true;
      }
      return false;
    },

    deleteScene: (id) => {
      // Don't delete the last scene
      const sceneIds = Object.keys(get().project.scenes);
      if (sceneIds.length <= 1) return;

      const scenes = { ...get().project.scenes };
      delete scenes[id];

      // Delete all nodes associated with this scene
      const nodes = { ...get().project.nodes };
      Object.keys(nodes).forEach((nodeId) => {
        if (nodes[nodeId].sceneId === id) {
          delete nodes[nodeId];
        }
      });

      // Clear connections containing deleted nodes
      const connections = get().project.connections.filter(
        (conn) => nodes[conn.fromNode] && nodes[conn.toNode]
      );

      const nextActiveScene = sceneIds.find((sid) => sid !== id) || "default";

      // Clear entryNodeId if the entry node belonged to the deleted scene (BUG-02)
      const currentEntryNodeId = get().project.entryNodeId;
      const entryNodeId = currentEntryNodeId && !nodes[currentEntryNodeId] ? null : currentEntryNodeId;

      set({ activeSceneId: nextActiveScene });
      commit({ ...get().project, scenes, nodes, connections, entryNodeId });
    },

    // --- Node Actions ---
    addNode: (type, x, y) => {
      const existingIds = new Set(Object.keys(get().project.nodes));
      const id = generateId(existingIds);
      const sceneId = get().activeSceneId;
      const newNode: ArcNode = {
        id,
        type,
        x,
        y,
        sceneId,
        data: { title: `${type.toUpperCase()} Node` }
      };

      commit({
        ...get().project,
        nodes: { ...get().project.nodes, [id]: newNode }
      });
      return id;
    },

    updateNodeData: (id, data) => {
      const nodes = { ...get().project.nodes };
      if (nodes[id]) {
        nodes[id] = {
          ...nodes[id],
          data: { ...nodes[id].data, ...data }
        };
        commit({ ...get().project, nodes });
      }
    },

    updateNodePosition: (id, x, y) => {
      // Visual-only update without commit — keeps dragging smooth (BUG-03: commit happens on drag stop)
      set((state) => {
        const nodes = { ...state.project.nodes };
        if (nodes[id]) {
          nodes[id] = { ...nodes[id], x, y };
        }
        return {
          project: { ...state.project, nodes }
        };
      });
    },

    // Commits the final drag position to undo history (BUG-03)
    commitNodePosition: (id, x, y) => {
      const nodes = { ...get().project.nodes };
      if (nodes[id]) {
        nodes[id] = { ...nodes[id], x, y };
        commit({ ...get().project, nodes });
      }
    },

    deleteNode: (id) => {
      const nodes = { ...get().project.nodes };
      delete nodes[id];

      // Delete all connections involving this node
      const connections = get().project.connections.filter(
        (conn) => conn.fromNode !== id && conn.toNode !== id
      );

      let entryNodeId = get().project.entryNodeId;
      if (entryNodeId === id) {
        entryNodeId = null;
      }

      set({ selectedNodeId: get().selectedNodeId === id ? null : get().selectedNodeId });
      commit({ ...get().project, nodes, connections, entryNodeId });
    },

    // Bulk-delete multiple nodes in a single commit for atomic undo (EDGE-08)
    deleteNodes: (ids) => {
      const nodes = { ...get().project.nodes };
      ids.forEach(id => delete nodes[id]);

      const connections = get().project.connections.filter(
        (conn) => !ids.includes(conn.fromNode) && !ids.includes(conn.toNode)
      );

      let entryNodeId = get().project.entryNodeId;
      if (entryNodeId && ids.includes(entryNodeId)) entryNodeId = null;

      set({ selectedNodeId: ids.includes(get().selectedNodeId ?? '') ? null : get().selectedNodeId });
      commit({ ...get().project, nodes, connections, entryNodeId });
    },

    // --- Connection Actions ---
    addConnection: (fromNode, fromSlot, toNode, toSlot) => {
      const id = `${fromNode}_${fromSlot}_to_${toNode}_${toSlot}`;
      // Remove any existing connection from the same outgoing slot (one connection per slot)
      let connections = get().project.connections.filter(
        (conn) => !(conn.fromNode === fromNode && conn.fromSlot === fromSlot)
      );
      
      const newConn: ArcConnection = { id, fromNode, fromSlot, toNode, toSlot };
      connections.push(newConn);

      commit({ ...get().project, connections });
    },

    deleteConnection: (id) => {
      const connections = get().project.connections.filter((conn) => conn.id !== id);
      commit({ ...get().project, connections });
    },

    // Bulk-delete multiple connections in a single commit for atomic undo (EDGE-07)
    deleteConnections: (ids) => {
      const idSet = new Set(ids);
      const connections = get().project.connections.filter((conn) => !idSet.has(conn.id));
      commit({ ...get().project, connections });
    },

    // --- Asset Actions ---
    addAsset: (path) => {
      if (get().project.assets.includes(path)) return;
      commit({
        ...get().project,
        assets: [...get().project.assets, path]
      });
    },

    deleteAsset: (path) => {
      const assets = get().project.assets.filter((p) => p !== path);
      
      // Clean character portraits referencing this path
      const characters = { ...get().project.characters };
      Object.keys(characters).forEach((charId) => {
        characters[charId] = {
          ...characters[charId],
          portraits: characters[charId].portraits.filter((p) => p !== path)
        };
      });

      // Clean node image attachments
      const nodes = { ...get().project.nodes };
      Object.keys(nodes).forEach((nodeId) => {
        if (nodes[nodeId].data.imageAttachment === path) {
          nodes[nodeId] = {
            ...nodes[nodeId],
            data: { ...nodes[nodeId].data, imageAttachment: undefined }
          };
        }
      });

      commit({ ...get().project, assets, characters, nodes });
    },

    // --- Undo / Redo ---
    undo: () => {
      const past = get().past;
      if (past.length === 0) return;

      const previous = past[past.length - 1];
      const newPast = past.slice(0, past.length - 1);

      set((state) => ({
        past: newPast,
        future: [state.project, ...state.future],
        project: previous,
        selectedNodeId: null
      }));
    },

    redo: () => {
      const future = get().future;
      if (future.length === 0) return;

      const next = future[0];
      const newFuture = future.slice(1);

      set((state) => ({
        past: [...state.past, state.project],
        future: newFuture,
        project: next,
        selectedNodeId: null
      }));
    }
  };
});
