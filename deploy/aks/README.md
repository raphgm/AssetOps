# AssetOps Intelligence on AKS / AKS on Azure Local

`inference.yaml` runs an OpenAI-compatible model server inside the cluster. Point the app at it:

```
AI_PROVIDER=foundry
FOUNDRY_ENDPOINT=http://inference.assetops.svc.cluster.local:5273/v1
FOUNDRY_MODEL=assetops-local
```

Label the AssetOps web pods `app: assetops-web` so the NetworkPolicy lets them in. Asset and maintenance data never leave the cluster.

On a workstation, Foundry Local works the same way: set `FOUNDRY_ENDPOINT` to the endpoint `foundry service status` prints and `FOUNDRY_MODEL` to the model id it lists.
