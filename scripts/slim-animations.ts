#!/usr/bin/env tsx
/**
 * Remove everything but the movement from animation files. Mixamo and FBX
 * exports carry a full copy of the soldier's body, which the game never uses.
 * The bones, times and values stay exactly as they were.
 *
 *   npm run slim-animations                     all files in public/assets/character/animations
 *   npm run slim-animations -- <file.glb> ...   only these
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const FOLDER = 'public/assets/character/animations'
const GLB = 0x46546c67
const JSON_CHUNK = 0x4e4f534a
const BINARY_CHUNK = 0x004e4942

function slim(file: string): Buffer | null {
  const bytes = readFileSync(file)
  if (bytes.readUInt32LE(0) !== GLB) throw new Error(`${file} is not a .glb file`)
  const jsonLength = bytes.readUInt32LE(12)
  const gltf = JSON.parse(bytes.toString('utf8', 20, 20 + jsonLength))
  if (!gltf.animations?.length || !gltf.meshes) return null
  const binary = bytes.subarray(28 + jsonLength)

  const accessors: any[] = []
  const views: any[] = []
  const parts: Buffer[] = []
  let length = 0
  const movedViews = new Map<number, number>()
  const movedAccessors = new Map<number, number>()
  const keepView = (index: number) => {
    if (!movedViews.has(index)) {
      const { byteOffset = 0, byteLength, byteStride } = gltf.bufferViews[index]
      movedViews.set(index, views.length)
      views.push({ buffer: 0, byteOffset: length, byteLength, ...(byteStride && { byteStride }) })
      const padding = (4 - (byteLength % 4)) % 4
      parts.push(binary.subarray(byteOffset, byteOffset + byteLength), Buffer.alloc(padding))
      length += byteLength + padding
    }
    return movedViews.get(index)!
  }
  const keepAccessor = (index: number) => {
    if (!movedAccessors.has(index)) {
      const accessor = gltf.accessors[index]
      if (accessor.sparse) throw new Error(`${file} has sparse data, which this script can't move`)
      movedAccessors.set(index, accessors.length)
      accessors.push({ ...accessor, ...(accessor.bufferView !== undefined && { bufferView: keepView(accessor.bufferView) }) })
    }
    return movedAccessors.get(index)!
  }
  for (const { samplers } of gltf.animations) {
    for (const sampler of samplers) {
      sampler.input = keepAccessor(sampler.input)
      sampler.output = keepAccessor(sampler.output)
    }
  }
  for (const node of gltf.nodes) {
    delete node.mesh
    delete node.skin
  }
  const { asset, scene, scenes, nodes, animations } = gltf
  const json = JSON.stringify({ asset, scene, scenes, nodes, animations, accessors, bufferViews: views, buffers: [{ byteLength: length }] })
  return writeGlb(Buffer.from(json), Buffer.concat(parts))
}

function writeGlb(json: Buffer, binary: Buffer): Buffer {
  const text = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, ' ')])
  const header = Buffer.alloc(20)
  header.writeUInt32LE(GLB, 0)
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(28 + text.length + binary.length, 8)
  header.writeUInt32LE(text.length, 12)
  header.writeUInt32LE(JSON_CHUNK, 16)
  const binaryHeader = Buffer.alloc(8)
  binaryHeader.writeUInt32LE(binary.length, 0)
  binaryHeader.writeUInt32LE(BINARY_CHUNK, 4)
  return Buffer.concat([header, text, binaryHeader, binary])
}

const named = process.argv.slice(2)
const files = named.length > 0 ? named : readdirSync(FOLDER).filter((name) => name.endsWith('.glb')).map((name) => join(FOLDER, name))
for (const file of files) {
  const result = slim(file)
  if (!result) continue
  const before = readFileSync(file).length
  writeFileSync(file, result)
  console.log(`${file}: ${Math.round(before / 1024)} KB to ${Math.round(result.length / 1024)} KB`)
}
