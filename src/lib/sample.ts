import type { Plan } from '../types';

// A small 3-room apartment (10m x 8m) to try the editor without uploading anything.
export function samplePlan(): Plan {
  const W = (id: string, ax: number, az: number, bx: number, bz: number, exterior = false) => ({
    id, a: { x: ax, z: az }, b: { x: bx, z: bz }, thickness: exterior ? 0.25 : 0.12, height: 2.7, color: '#f3f1ec', exterior,
  });
  return {
    version: 1,
    walls: [
      W('w_n', 0, 0, 10, 0, true),
      W('w_e', 10, 0, 10, 8, true),
      W('w_s', 10, 8, 0, 8, true),
      W('w_w', 0, 8, 0, 0, true),
      W('w_bed', 6, 0, 6, 5),
      W('w_bed2', 6, 5, 10, 5),
      W('w_bath', 0, 5.5, 3, 5.5),
      W('w_bath2', 3, 5.5, 3, 8),
    ],
    openings: [
      { id: 'o_front', wallId: 'w_s', type: 'door', offset: 5, width: 1.0, height: 2.1, sill: 0 },
      { id: 'o_win1', wallId: 'w_n', type: 'window', offset: 2.5, width: 1.8, height: 1.4, sill: 0.9 },
      { id: 'o_win2', wallId: 'w_n', type: 'window', offset: 8, width: 1.4, height: 1.3, sill: 0.9 },
      { id: 'o_win3', wallId: 'w_e', type: 'window', offset: 6.5, width: 1.2, height: 1.3, sill: 0.9 },
      { id: 'o_bed', wallId: 'w_bed2', type: 'door', offset: 1, width: 0.85, height: 2.1, sill: 0 },
      { id: 'o_bath', wallId: 'w_bath2', type: 'door', offset: 1.2, width: 0.8, height: 2.1, sill: 0 },
    ],
    rooms: [
      { id: 'r_living', name: 'Living room', polygon: [{ x: 0, z: 0 }, { x: 6, z: 0 }, { x: 6, z: 5 }, { x: 10, z: 5 }, { x: 10, z: 8 }, { x: 3, z: 8 }, { x: 3, z: 5.5 }, { x: 0, z: 5.5 }], floorMaterial: 'wood', floorColor: '#c8a47e' },
      { id: 'r_bed', name: 'Bedroom', polygon: [{ x: 6, z: 0 }, { x: 10, z: 0 }, { x: 10, z: 5 }, { x: 6, z: 5 }], floorMaterial: 'wood', floorColor: '#b08a66' },
      { id: 'r_bath', name: 'Bathroom', polygon: [{ x: 0, z: 5.5 }, { x: 3, z: 5.5 }, { x: 3, z: 8 }, { x: 0, z: 8 }], floorMaterial: 'tile', floorColor: '#dfe3e6' },
    ],
    items: [
      { id: 'i_sofa', type: 'sofa', x: 2.5, z: 3.6, rotation: 180 },
      { id: 'i_ct', type: 'coffee_table', x: 2.5, z: 2.5, rotation: 0 },
      { id: 'i_tvu', type: 'tv_cabinet', x: 2.5, z: 0.4, rotation: 0 },
      { id: 'i_tv', type: 'tv', x: 2.5, z: 0.4, rotation: 0 },
      { id: 'i_rug', type: 'rug', x: 2.5, z: 2.6, rotation: 0 },
      { id: 'i_bed', type: 'bed_double', x: 8, z: 1.3, rotation: 0 },
      { id: 'i_ns1', type: 'nightstand', x: 6.8, z: 0.4, rotation: 0 },
      { id: 'i_ns2', type: 'nightstand', x: 9.2, z: 0.4, rotation: 0 },
      { id: 'i_wd', type: 'wardrobe', x: 8, z: 4.5, rotation: 180 },
      { id: 'i_fr', type: 'fridge', x: 9.5, z: 7.5, rotation: 180 },
      { id: 'i_k1', type: 'kitchen_base', x: 8.8, z: 7.55, rotation: 180 },
      { id: 'i_sink', type: 'sink', x: 8.1, z: 7.55, rotation: 180 },
      { id: 'i_st', type: 'stove', x: 7.4, z: 7.55, rotation: 180 },
      { id: 'i_dt', type: 'dining_table', x: 6, z: 6.2, rotation: 0 },
      { id: 'i_c1', type: 'chair', x: 5.5, z: 5.6, rotation: 0 },
      { id: 'i_c2', type: 'chair', x: 6.5, z: 5.6, rotation: 0 },
      { id: 'i_toilet', type: 'toilet', x: 0.4, z: 7.4, rotation: 90 },
      { id: 'i_van', type: 'vanity', x: 1.5, z: 7.6, rotation: 180 },
      { id: 'i_plant', type: 'plant', x: 0.5, z: 0.5, rotation: 0 },
    ],
  };
}
