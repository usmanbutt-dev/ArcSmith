import { create } from 'zustand';
import type { ProjectData, Character, Variable, Scene, ArcNode, ArcConnection, NodeType, NodeData, VariableType } from '../types/project.ts';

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
  newProject: () => void;
  updateProjectMeta: (title: string, description: string) => void;
  setEntryNode: (nodeId: string | null) => void;
  setSelectedNodeId: (nodeId: string | null) => void;
  setActiveSceneId: (sceneId: string) => void;

  // Character Actions
  addCharacter: (name: string) => boolean;
  updateCharacter: (id: string, name: string, portraits: string[]) => boolean;
  deleteCharacter: (id: string) => void;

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
  deleteNode: (id: string) => void;

  // Connection Actions
  addConnection: (fromNode: string, fromSlot: string, toNode: string, toSlot: string) => void;
  deleteConnection: (id: string) => void;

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
  characters: {},
  variables: {},
  scenes: {
    "default": { id: "default", name: "Main Story", color: "#8b5cf6" }
  },
  nodes: {},
  connections: [],
  assets: []
};

// Unique ID Generator
const generateId = () => Math.random().toString(36).substring(2, 9);

export const useProjectStore = create<ProjectState>((set, get) => {
  // Helper to commit current state to history
  const commit = (nextProject: ProjectData) => {
    set((state) => ({
      past: [...state.past, state.project],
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
      const sanitized: ProjectData = {
        title: project.title || "Untitled Narrative",
        description: project.description || "",
        entryNodeId: project.entryNodeId || null,
        scenes: project.scenes || {},
        nodes: project.nodes || {},
        connections: project.connections || [],
        characters: project.characters || {},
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
      const newChar: Character = { id, name: name.trim(), portraits: [] };
      commit({
        ...get().project,
        characters: { ...get().project.characters, [id]: newChar }
      });
      return true;
    },

    updateCharacter: (id, name, portraits) => {
      const nameExists = Object.values(get().project.characters).some(
        (c) => c.id !== id && c.name.trim().toLowerCase() === name.trim().toLowerCase()
      );
      if (nameExists) return false;

      const characters = { ...get().project.characters };
      if (characters[id]) {
        characters[id] = { ...characters[id], name: name.trim(), portraits };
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

      set({ activeSceneId: nextActiveScene });
      commit({ ...get().project, scenes, nodes, connections });
    },

    // --- Node Actions ---
    addNode: (type, x, y) => {
      const id = generateId();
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
      // Direct update without commit for smooth dragging performance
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
